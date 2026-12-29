import registry from "../parts.json";

export type Part = {
  number: number;
  label: string;
  slug: string;
  name: string;
  description: string;
  href: string;
  shortRoute: string;
  dateAdded: string;
};

export const parts: Part[] = registry.parts.map((part) => ({
  number: part.number,
  label: part.label,
  slug: part.slug,
  name: part.name,
  description: part.description,
  href: part.route.replace(/\/$/, ""),
  shortRoute: part.shortRoute,
  dateAdded: part.dateAdded,
}));
