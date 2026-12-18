import React, { useState } from 'react';
import { View, Image, Text, StyleSheet, TouchableOpacity } from 'react-native';
import { colors, borderRadius } from '../theme';

interface ImagePosition {
  posX: number;
  posY: number;
  scale: number;
}

interface ImageMetadata {
  desktop?: {
    src?: string;
    position?: ImagePosition;
    objectFit?: string;
  };
  mobile?: {
    src?: string;
    position?: ImagePosition;
    objectFit?: string;
  };
}

interface EmployeeAvatarProps {
  avatarUrl?: string | null;
  avatarMetadata?: ImageMetadata | null;
  employeeName: string;
  size?: number;
  onPress?: () => void;
}

export default function EmployeeAvatar({
  avatarUrl,
  avatarMetadata,
  employeeName,
  size = 48,
  onPress,
}: EmployeeAvatarProps) {
  const position = avatarMetadata?.mobile?.position || avatarMetadata?.desktop?.position || { posX: 0, posY: 0, scale: 1 };
  const objectFit = avatarMetadata?.mobile?.objectFit || avatarMetadata?.desktop?.objectFit || 'cover';
  // Proporcje zdjęcia po wczytaniu (u515): zdjęcie wypełnia kółko jak „cover”, ale nie jest do niego przycięte przed
  // przesunięciem kadru — przesunięcie odsłania też części obcinane przez „cover” (np. czubek głowy), jak na Macu i w CRM.
  const [loaded, setLoaded] = useState<{ uri: string; ratio: number } | null>(null);
  const ratio = loaded && loaded.uri === avatarUrl ? loaded.ratio : 1;
  const cover = objectFit !== 'contain';
  const side = size * position.scale;
  const imageWidth = cover && ratio > 1 ? side * ratio : side;
  const imageHeight = cover && ratio < 1 ? side / ratio : side;

  const Container = onPress ? TouchableOpacity : View;

  return (
    <Container
      onPress={onPress}
      style={[
        styles.container,
        {
          width: size,
          height: size,
          borderRadius: size / 2,
        },
      ]}
    >
      {avatarUrl ? (
        <View style={styles.imageContainer}>
          <Image
            source={{ uri: avatarUrl }}
            onLoad={(event) => {
              const { width, height } = event.nativeEvent.source;
              if (width > 0 && height > 0) setLoaded({ uri: avatarUrl || '', ratio: width / height });
            }}
            style={[
              styles.image,
              {
                width: imageWidth,
                height: imageHeight,
                transform: [
                  { translateX: (position.posX / 100) * size },
                  { translateY: (position.posY / 100) * size },
                ],
                resizeMode: objectFit === 'contain' ? 'contain' : 'cover',
              },
            ]}
          />
        </View>
      ) : (
        <View style={styles.placeholder}>
          <Text style={[styles.placeholderText, { fontSize: size / 2.5 }]}>
            {employeeName ? employeeName.charAt(0).toUpperCase() : '?'}
          </Text>
        </View>
      )}
    </Container>
  );
}

const styles = StyleSheet.create({
  container: {
    borderWidth: 2,
    borderColor: colors.primary.gold,
    backgroundColor: colors.background.tertiary,
    overflow: 'hidden',
  },
  imageContainer: {
    width: '100%',
    height: '100%',
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  image: {
    position: 'absolute',
  },
  placeholder: {
    width: '100%',
    height: '100%',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.background.tertiary,
  },
  placeholderText: {
    color: colors.text.tertiary,
    fontWeight: '600',
  },
});
