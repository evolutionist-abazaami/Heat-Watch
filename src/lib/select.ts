import type { Catalog, Season } from '../data/types';

export const landCoverFor = (c: Catalog, year: number) => c.land_cover.find((l) => l.year === year);
export const periodLabel = (p: { year: number; season: Season }) => `${p.season === 'dry' ? 'Dry' : 'Wet'} season ${p.year}`;
