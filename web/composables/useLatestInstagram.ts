import { gql } from "graphql-tag";

export type HomeInstagramPosition = "CARRUSEL" | "ARRIBA" | "FINAL";

export interface LatestInstagramPost {
  id: string;
  username: string;
  caption: string;
  permalink: string;
  imageUrl: string;
  /** Foto de perfil de la cuenta; null: se pone el logo de Instagram. */
  avatarUrl: string | null;
  isVideo: boolean;
  publishedAt: string;
  position: HomeInstagramPosition;
}

/** Ultima publicacion de Instagram para la portada; null si esta desactivada o no hay ninguna. */
export const LATEST_INSTAGRAM_QUERY = gql`
  query LatestInstagramPost {
    latestInstagramPost { id username caption permalink imageUrl avatarUrl isVideo publishedAt position }
  }
`;
