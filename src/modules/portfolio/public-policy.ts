type PublicImage = { id: string; url: string };

type CaseRow = {
  id: string;
  category: string;
  classification: string;
  title: string;
  client: string;
  completedMonth: string;
  lead: string;
  coverImage: PublicImage | null;
  overview: string;
  sectionsJson: string;
  sortOrder: number;
};

export function toPublicCaseSummary(row: CaseRow) {
  return {
    id: row.id,
    category: row.category,
    classification: row.classification,
    title: row.title,
    client: row.client,
    completedMonth: row.completedMonth,
    lead: row.lead,
    coverImage: row.coverImage,
    overview: row.overview,
    sortOrder: row.sortOrder,
  };
}

export function toPublicCaseDetail(row: CaseRow & { hasVideo: boolean }) {
  return {
    ...toPublicCaseSummary(row),
    hasVideo: row.hasVideo,
    sections: JSON.parse(row.sectionsJson),
  };
}
