const DOMAIN_STYLES: Record<string, string> = {
  physics: "border-sky-200 bg-sky-50 text-sky-800",
  economics: "border-amber-200 bg-amber-50 text-amber-800",
  rust: "border-orange-200 bg-orange-50 text-orange-800",
  mathematics: "border-violet-200 bg-violet-50 text-violet-800",
  biology: "border-emerald-200 bg-emerald-50 text-emerald-800",
  history: "border-rose-200 bg-rose-50 text-rose-800",
};

export function domainClasses(domain: string): string {
  return DOMAIN_STYLES[domain.toLowerCase()] ?? "border-stone-200 bg-stone-50 text-stone-700";
}

export function domainLabel(domain: string): string {
  return domain.split(/[-_\s]+/).map((part) => part.charAt(0).toUpperCase() + part.slice(1)).join(" ");
}
