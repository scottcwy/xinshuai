type PublicImage = { id: string; url: string };

type CaseSummary = {
  id: string;
  title: string;
  category: string;
  coverImage: PublicImage | null;
  sortOrder: number;
};

type MemberRow = {
  id: string;
  name: string;
  role: string;
  location: string;
  experience: string;
  education: string;
  honors: string;
  bio: string;
  experienceItemsJson: string;
  portraitImage: PublicImage | null;
  sortOrder: number;
};

export function toPublicMemberSummary(row: MemberRow, cases: CaseSummary[]) {
  return {
    id: row.id,
    name: row.name,
    role: row.role,
    location: row.location,
    experience: row.experience,
    education: row.education,
    honors: row.honors,
    bio: row.bio,
    experienceItems: JSON.parse(row.experienceItemsJson),
    portraitImage: row.portraitImage,
    portfolioCases: cases.map((item) => ({
      id: item.id,
      title: item.title,
      category: item.category,
      coverImage: item.coverImage,
      sortOrder: item.sortOrder,
    })),
    sortOrder: row.sortOrder,
  };
}
