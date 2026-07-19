type PublicImage = { id: string; url: string };

export function toPublicSocialAccount(row: {
  id: string;
  name: string;
  logoImage: PublicImage | null;
  url: string | null;
  sortOrder: number;
}) {
  return {
    id: row.id,
    name: row.name,
    logoImage: row.logoImage,
    url: row.url,
    sortOrder: row.sortOrder,
  };
}
