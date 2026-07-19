type PublicImage = { id: string; url: string };

export function toPublicBrand(row: {
  id: string;
  name: string;
  logoImage: PublicImage | null;
  websiteUrl: string | null;
  sortOrder: number;
}) {
  return {
    id: row.id,
    name: row.name,
    logoImage: row.logoImage,
    websiteUrl: row.websiteUrl,
    sortOrder: row.sortOrder,
  };
}
