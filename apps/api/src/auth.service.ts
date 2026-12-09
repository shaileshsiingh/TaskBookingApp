import {
  BadRequestException,
  ConflictException,
  Injectable,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { UserRole } from '@prisma/client';
import { betterAuth } from 'better-auth';
import { prismaAdapter } from '@better-auth/prisma-adapter';
import { expo } from '@better-auth/expo';
import { phoneNumber } from 'better-auth/plugins';
import { IncomingHttpHeaders } from 'node:http';
import { fromNodeHeaders } from 'better-auth/node';
import { PrismaService } from './prisma.service.js';
import { Msg91Service } from './msg91.service.js';
import { TwilioVerifyService } from './twilio-verify.service.js';

type OtpProvider = {
  sendOtp(phoneNumber: string): Promise<void>;
  verifyOtp(phoneNumber: string, code: string): Promise<boolean>;
};

type ProfileInput = {
  name?: unknown;
  phone?: unknown;
  role?: unknown;
  serviceArea?: unknown;
  serviceIds?: unknown;
  ageYears?: unknown;
  experienceYears?: unknown;
};

type Identity = {
  authUserId: string;
  authName: string;
  phoneNumber?: string;
};

function createAuth(
  prisma: PrismaService,
  otpProvider: OtpProvider,
  secret: string,
  authMode: 'email' | 'phone',
) {
  const trustedOrigins = [
    'taskly-customer://',
    'taskly-partner://',
    ...(process.env.NODE_ENV === 'development' ? ['exp://', 'exp://**'] : []),
    ...(process.env.BETTER_AUTH_TRUSTED_ORIGINS ?? '')
      .split(',')
      .map((origin) => origin.trim())
      .filter(Boolean),
  ];

  const googleClientId = process.env.GOOGLE_OAUTH_CLIENT_ID?.trim();
  const googleClientSecret = process.env.GOOGLE_OAUTH_CLIENT_SECRET?.trim();

  return betterAuth({
    appName: 'Task Platform',
    baseURL:
      process.env.BETTER_AUTH_URL ??
      `http://localhost:${process.env.PORT ?? 3000}/api/auth`,
    secret,
    trustedOrigins,
    database: prismaAdapter(prisma, { provider: 'postgresql' }),
    user: { modelName: 'authUser' },
    session: { modelName: 'authSession' },
    account: {
      modelName: 'authAccount',
      // Lets a Google sign-in attach to an existing account with the same
      // email instead of throwing account_not_linked -- expected here since
      // AUTH_MODE=email already lets people sign up with plain email/password,
      // so the same person trying Google afterward is the common case, not
      // an edge case to block. trustedProviders alone isn't enough: better-auth
      // separately requires the *existing local* account's email to already be
      // verified (requireLocalEmailVerified, defaults true) before it'll link --
      // but our email/password test-mode signup never verifies emails at all,
      // so every local account would otherwise fail that check regardless of
      // the Google side. Confirmed by reading node_modules/better-auth's own
      // oauth2/link-account.mjs rather than relying on docs for this one.
      accountLinking: {
        enabled: true,
        trustedProviders: ['google'],
        requireLocalEmailVerified: false,
      },
    },
    verification: { modelName: 'authVerification' },
    emailAndPassword: { enabled: authMode === 'email' },
    advanced: {
      // The Expo OAuth flow's state-verification cookie is set on our
      // domain at /expo-authorization-proxy, then has to survive a
      // redirect out to Google and back before /callback/google can read
      // it -- a genuinely cross-site round trip. The default SameSite=Lax
      // doesn't reliably survive that in the ephemeral browser session
      // Expo's WebBrowser opens, which showed up as "State not found" in
      // production. None+Secure is the config this specific flow needs;
      // our own mobile API calls don't rely on automatic cookie sending
      // anyway (they attach the session cookie as a header manually), so
      // this doesn't loosen anything that actually matters elsewhere.
      defaultCookieAttributes: { sameSite: 'none', secure: true },
    },
    ...(googleClientId && googleClientSecret
      ? {
          socialProviders: {
            google: { clientId: googleClientId, clientSecret: googleClientSecret },
          },
        }
      : {}),
    plugins: [
      expo(),
      ...(authMode === 'phone'
        ? [
            phoneNumber({
              otpLength: 6,
              expiresIn: 300,
              allowedAttempts: 5,
              phoneNumberValidator: (value) => /^\+91[6-9]\d{9}$/.test(value),
              sendOTP: ({ phoneNumber: value }) => otpProvider.sendOtp(value),
              verifyOTP: ({ phoneNumber: value, code }) =>
                otpProvider.verifyOtp(value, code),
              signUpOnVerification: {
                getTempEmail: (value) =>
                  `${value.replace(/\D/g, '')}@phone.task-platform.invalid`,
                getTempName: (value) => value,
              },
            }),
          ]
        : []),
    ],
  });
}

type AuthInstance = ReturnType<typeof createAuth>;

@Injectable()
export class AuthService {
  private auth: AuthInstance | undefined;

  constructor(
    private readonly prisma: PrismaService,
    private readonly msg91: Msg91Service,
    private readonly twilioVerify: TwilioVerifyService,
  ) {}

  getAuth() {
    if (this.auth) return this.auth;

    const authMode = this.getAuthMode();
    const secret = process.env.BETTER_AUTH_SECRET?.trim();
    if (!secret || secret.length < 32) {
      throw new ServiceUnavailableException(
        'Authentication is not configured. Set BETTER_AUTH_SECRET to a random secret of at least 32 characters.',
      );
    }

    this.auth = createAuth(this.prisma, this.getOtpProvider(), secret, authMode);
    return this.auth;
  }

  private getOtpProvider(): OtpProvider {
    const provider = (process.env.OTP_PROVIDER ?? 'msg91').trim();
    if (provider === 'twilio_whatsapp') return this.twilioVerify;
    if (provider === 'msg91') return this.msg91;
    throw new ServiceUnavailableException(
      'OTP_PROVIDER must be either "msg91" or "twilio_whatsapp".',
    );
  }

  async syncCurrentUser(
    headers: IncomingHttpHeaders,
    input: ProfileInput,
  ) {
    const session = await this.getAuth().api.getSession({
      headers: fromNodeHeaders(headers),
    });
    if (!session) throw new UnauthorizedException('Sign in to continue.');

    const sessionUser = session.user;
    const phoneNumber =
      'phoneNumber' in sessionUser && typeof sessionUser.phoneNumber === 'string'
        ? sessionUser.phoneNumber
        : '';
    let phone: string;
    if (this.getAuthMode() === 'phone') {
      const phoneVerified =
        'phoneNumberVerified' in sessionUser &&
        sessionUser.phoneNumberVerified === true;
      if (!phoneVerified) {
        throw new UnauthorizedException('Verify your phone number to continue.');
      }
      phone = this.toApplicationPhone(phoneNumber);
    } else {
      const linkedUser = await this.prisma.user.findUnique({
        where: { authUserId: sessionUser.id },
        select: { phone: true },
      });
      const suppliedPhone =
        typeof input.phone === 'string' ? input.phone : linkedUser?.phone;
      if (typeof suppliedPhone !== 'string') {
        throw new BadRequestException('Enter a mobile number to finish setting up your account.');
      }
      phone = this.toApplicationPhone(
        suppliedPhone,
        this.getAuthMode() === 'email',
      );
    }
    const authName =
      typeof sessionUser.name === 'string' ? sessionUser.name.trim() : '';
    const identity: Identity = {
      authUserId: sessionUser.id,
      authName,
      ...(phoneNumber ? { phoneNumber } : {}),
    };

    return this.syncApplicationUser(identity, input, phone);
  }

  async getCurrentApplicationUser(headers: IncomingHttpHeaders) {
    const session = await this.getAuth().api.getSession({
      headers: fromNodeHeaders(headers),
    });
    if (!session) throw new UnauthorizedException('Sign in to continue.');

    const phoneNumber =
      'phoneNumber' in session.user &&
      typeof session.user.phoneNumber === 'string'
        ? session.user.phoneNumber
        : '';
    if (this.getAuthMode() === 'phone') {
      if (
        !('phoneNumberVerified' in session.user) ||
        session.user.phoneNumberVerified !== true
      ) {
        throw new UnauthorizedException('Verify your phone number to continue.');
      }
    }

    const user = await this.prisma.user.findUnique({
      where: { authUserId: session.user.id },
      select: {
        id: true,
        role: true,
        name: true,
        phone: true,
      },
    });
    if (
      !user ||
      (this.getAuthMode() === 'phone' &&
        user.phone !== this.toApplicationPhone(phoneNumber))
    ) {
      throw new UnauthorizedException('Complete your account setup to continue.');
    }

    return user;
  }

  private async syncApplicationUser(
    identity: Identity,
    input: ProfileInput,
    phone: string,
  ) {
    const linkedUser = await this.prisma.user.findUnique({
      where: { authUserId: identity.authUserId },
      select: {
        id: true,
        authUserId: true,
        role: true,
        name: true,
        phone: true,
        providerProfile: { select: { verified: true, available: true } },
      },
    });
    if (!linkedUser && this.getAuthMode() === 'email') {
      const existingPhone = await this.prisma.user.findUnique({
        where: { phone },
        select: { id: true },
      });
      if (existingPhone) {
        throw new ConflictException(
          'This phone number already belongs to an account. Use a different test number or sign in to its linked account.',
        );
      }
    }
    const existingUser =
      linkedUser ??
      (this.getAuthMode() === 'phone'
        ? await this.prisma.user.findUnique({
            where: { phone },
            select: {
              id: true,
              authUserId: true,
              role: true,
              name: true,
              phone: true,
              providerProfile: { select: { verified: true, available: true } },
            },
          })
        : null);

    if (existingUser) {
      if (
        existingUser.authUserId &&
        existingUser.authUserId !== identity.authUserId
      ) {
        throw new ConflictException(
          'This phone number is already linked to another sign-in account.',
        );
      }

      if (
        existingUser.authUserId !== identity.authUserId &&
        input.role !== undefined &&
        input.role !== existingUser.role
      ) {
        throw new ConflictException(
          'This phone number already belongs to a different account type.',
        );
      }

      const requestedName =
        typeof input.name === 'string' ? input.name.trim() : '';
      const user = await this.prisma.user.update({
        where: { id: existingUser.id },
        data: {
          authUserId: identity.authUserId,
          ...(existingUser.role === UserRole.CUSTOMER && requestedName
            ? { name: requestedName }
            : {}),
        },
        select: {
          id: true,
          role: true,
          name: true,
          phone: true,
          providerProfile: { select: { verified: true, available: true } },
        },
      });
      return this.toPublicUser(user);
    }

    const role =
      input.role === UserRole.PROVIDER
        ? UserRole.PROVIDER
        : input.role === undefined || input.role === UserRole.CUSTOMER
          ? UserRole.CUSTOMER
          : null;
    if (!role) throw new BadRequestException('Choose a valid account type.');

    const name = typeof input.name === 'string' ? input.name.trim() : identity.authName;
    if (!name || name === identity.phoneNumber) {
      throw new BadRequestException('Enter your name to finish setting up your account.');
    }

    if (role === UserRole.CUSTOMER) {
      const user = await this.prisma.user.create({
        data: {
          authUserId: identity.authUserId,
          role,
          name,
          phone,
        },
        select: {
          id: true,
          role: true,
          name: true,
          phone: true,
          providerProfile: { select: { verified: true, available: true } },
        },
      });
      return this.toPublicUser(user);
    }

    const serviceArea =
      typeof input.serviceArea === 'string' ? input.serviceArea.trim() : '';
    const serviceIds = Array.isArray(input.serviceIds)
      ? [
          ...new Set(
            input.serviceIds
              .filter((id): id is string => typeof id === 'string')
              .map((id) => id.trim())
              .filter(Boolean),
          ),
        ]
      : [];
    if (!serviceArea) {
      throw new BadRequestException('Enter your service area.');
    }
    if (serviceIds.length === 0) {
      throw new BadRequestException('Choose at least one service you provide.');
    }

    let ageYears: number | undefined;
    if (input.ageYears !== undefined && input.ageYears !== '') {
      const age = Number(input.ageYears);
      if (!Number.isInteger(age) || age < 18 || age > 100) {
        throw new BadRequestException('Enter a valid age between 18 and 100.');
      }
      ageYears = age;
    }
    let experienceYears: number | undefined;
    if (input.experienceYears !== undefined && input.experienceYears !== '') {
      const experience = Number(input.experienceYears);
      if (!Number.isInteger(experience) || experience < 0 || experience > 80) {
        throw new BadRequestException('Enter a valid number of years of experience.');
      }
      experienceYears = experience;
    }

    const services = await this.prisma.service.findMany({
      where: { id: { in: serviceIds }, active: true },
      select: { id: true },
    });
    if (services.length !== serviceIds.length) {
      throw new BadRequestException('One or more selected services are unavailable.');
    }

    const user = await this.prisma.user.create({
      data: {
        authUserId: identity.authUserId,
        role,
        name,
        phone,
        providerProfile: {
          create: {
            serviceArea,
            ageYears,
            experienceYears,
            skills: {
              create: serviceIds.map((serviceId) => ({
                service: { connect: { id: serviceId } },
              })),
            },
          },
        },
      },
      select: {
        id: true,
        role: true,
        name: true,
        phone: true,
        providerProfile: { select: { verified: true, available: true } },
      },
    });
    return this.toPublicUser(user);
  }

  private toApplicationPhone(phoneNumber: string, allowTestNumber = false): string {
    if (allowTestNumber) {
      const digits = phoneNumber.replace(/\D/g, '');
      if (/^\d{7,15}$/.test(digits)) return digits;
      throw new BadRequestException(
        'Enter 7 to 15 digits for the test mobile number.',
      );
    }
    if (/^[6-9]\d{9}$/.test(phoneNumber)) return phoneNumber;
    if (/^\+91[6-9]\d{9}$/.test(phoneNumber)) return phoneNumber.slice(3);
    throw new BadRequestException('Enter a valid 10-digit Indian mobile number.');
  }

  private getAuthMode(): 'email' | 'phone' {
    const mode = process.env.AUTH_MODE ?? 'phone';
    if (mode !== 'email' && mode !== 'phone') {
      throw new ServiceUnavailableException(
        'AUTH_MODE must be either "email" or "phone".',
      );
    }
    return mode;
  }

  private toPublicUser(user: {
    id: string;
    role: UserRole;
    name: string;
    phone: string;
    providerProfile: { verified: boolean; available: boolean } | null;
  }) {
    return {
      id: user.id,
      role: user.role,
      name: user.name,
      phone: user.phone,
      providerVerified: user.providerProfile?.verified ?? false,
      providerAvailable: user.providerProfile?.available ?? true,
    };
  }
}
