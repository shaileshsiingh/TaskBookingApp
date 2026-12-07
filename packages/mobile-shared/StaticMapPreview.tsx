import { useState } from 'react';
import { Image, LayoutChangeEvent, StyleSheet, Text, View } from 'react-native';

// A 3x3 grid of raw OSM tiles stitched into one static preview -- no API key,
// no native map module (stays Expo-Go-compatible). This exact pattern (a
// small fixed grid of tiles for a one-off location preview, not continuous
// panning/zooming) is explicitly called out as acceptable under OSMF's tile
// usage policy: https://operations.osmfoundation.org/policies/tiles/
const TILE_SIZE = 256;

function lonToTileX(lon: number, zoom: number) {
  return ((lon + 180) / 360) * 2 ** zoom;
}

function latToTileY(lat: number, zoom: number) {
  const latRad = (lat * Math.PI) / 180;
  return ((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * 2 ** zoom;
}

type StaticMapPreviewProps = {
  latitude: number;
  longitude: number;
  zoom?: number;
  height?: number;
};

export default function StaticMapPreview({
  latitude,
  longitude,
  zoom = 15,
  height = 180,
}: StaticMapPreviewProps) {
  const [width, setWidth] = useState(0);

  const handleLayout = (event: LayoutChangeEvent) => {
    setWidth(event.nativeEvent.layout.width);
  };

  const xTile = lonToTileX(longitude, zoom);
  const yTile = latToTileY(latitude, zoom);
  const centerTileX = Math.floor(xTile);
  const centerTileY = Math.floor(yTile);
  const pixelOffsetX = (xTile - centerTileX) * TILE_SIZE;
  const pixelOffsetY = (yTile - centerTileY) * TILE_SIZE;

  const gridLeft = width / 2 - (TILE_SIZE + pixelOffsetX);
  const gridTop = height / 2 - (TILE_SIZE + pixelOffsetY);

  const tiles = [];
  for (let dy = -1; dy <= 1; dy += 1) {
    for (let dx = -1; dx <= 1; dx += 1) {
      const tileX = centerTileX + dx;
      const tileY = centerTileY + dy;
      tiles.push(
        <Image
          key={`${tileX}-${tileY}`}
          source={{
            uri: `https://tile.openstreetmap.org/${zoom}/${tileX}/${tileY}.png`,
            headers: { 'User-Agent': 'TaskPlatformApp/1.0' },
          }}
          style={{
            position: 'absolute',
            left: (dx + 1) * TILE_SIZE,
            top: (dy + 1) * TILE_SIZE,
            width: TILE_SIZE,
            height: TILE_SIZE,
          }}
        />,
      );
    }
  }

  return (
    <View style={[styles.container, { height }]} onLayout={handleLayout}>
      {width > 0 ? (
        <View
          style={{
            position: 'absolute',
            left: gridLeft,
            top: gridTop,
            width: TILE_SIZE * 3,
            height: TILE_SIZE * 3,
          }}
        >
          {tiles}
        </View>
      ) : null}
      <View pointerEvents="none" style={styles.pin}>
        <View style={styles.pinDot} />
      </View>
      <Text pointerEvents="none" style={styles.attribution}>
        © OpenStreetMap contributors
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    width: '100%',
    overflow: 'hidden',
    borderRadius: 14,
    backgroundColor: '#e3e9f0',
  },
  pin: {
    position: 'absolute',
    top: '50%',
    left: '50%',
    marginLeft: -9,
    marginTop: -18,
    alignItems: 'center',
  },
  pinDot: {
    width: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: '#1877f2',
    borderWidth: 2,
    borderColor: '#fff',
  },
  attribution: {
    position: 'absolute',
    bottom: 2,
    right: 6,
    fontSize: 9,
    color: '#4a5568',
    backgroundColor: 'rgba(255,255,255,0.7)',
    paddingHorizontal: 4,
    borderRadius: 3,
  },
});
