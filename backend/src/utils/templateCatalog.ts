import { Prisma, PrismaClient } from '@prisma/client';
import {
  FASHION_CONFIG,
  CERAMICS_CONFIG,
  PORTFOLIO_CONFIG,
  WINERY_CONFIG,
  BAKERY_CONFIG,
  INTERIOR_CONFIG,
  PHOTOGRAPHY_CONFIG,
} from './templateDefaults.js';

// The designer templates every installation needs. Used by the demo seed and, on startup, to add
// any that are missing (for example on a brand-new hosted database) without touching other data.
export const TEMPLATE_CATALOG = [
  {
    id: 'boutique-chic',
    name: "L'Atelier Studio",
    category: 'Fashion & Lifestyle',
    description: 'Minimalist editorial storefront with high-character serif typography and terracotta accents.',
    popularity: 'Most Popular',
    palette: ['#F2F3FB', '#FFFFFF', '#EAEBFA', '#AF4418', '#1E1C24'],
    defaultConfig: FASHION_CONFIG,
    previewImageUrl: 'https://images.unsplash.com/photo-1544441893-675973e31985?auto=format&fit=crop&w=800&q=80',
  },
  {
    id: 'kanso-ceramics',
    name: 'Kanso Living',
    category: 'Home & Ceramics',
    description: 'Warm earth tones, quiet spacing and tactile storytelling for artisan ceramic studios.',
    popularity: 'Trending',
    palette: ['#F9F6F2', '#E8E0D8', '#D4C9BE', '#6B5B4E', '#1E1C24'],
    defaultConfig: CERAMICS_CONFIG,
    previewImageUrl: 'https://images.unsplash.com/photo-1578749556568-bc2c40e68b61?auto=format&fit=crop&w=800&q=80',
  },
  {
    id: 'solis-portfolio',
    name: 'Solis Creative',
    category: 'Design & Architecture',
    description: 'Periwinkle grid and smooth transitions for creative studios and architect folios.',
    popularity: 'Staff Pick',
    palette: ['#F2F3FB', '#EAEBFA', '#DCE0F5', '#1E1C24', '#AF4418'],
    defaultConfig: PORTFOLIO_CONFIG,
    previewImageUrl: 'https://images.unsplash.com/photo-1600585154340-be6161a56a0c?auto=format&fit=crop&w=800&q=80',
  },
  {
    id: 'domaine-winery',
    name: 'Domaine Lefèvre',
    category: 'Winery & Vineyard',
    description: 'Earthy romantic vineyard layout with cellar allocations, tasting hours table and reservation flow.',
    popularity: 'New Release',
    palette: ['#3D1C1C', '#F5EEE8', '#C9A87C', '#2A1212', '#FFFFFF'],
    defaultConfig: WINERY_CONFIG,
    previewImageUrl: 'https://images.unsplash.com/photo-1506377247377-2a5b3b417ebb?auto=format&fit=crop&w=800&q=80',
  },
  {
    id: 'levain-bakery',
    name: 'Levain & Co.',
    category: 'Artisanal Bakery & Cafe',
    description: 'Warm auburn & oat palette with 36-hour sourdough timeline, morning bread drops and pre-order counter.',
    popularity: 'Staff Pick',
    palette: ['#F7F3EE', '#8B3A1A', '#E8C89A', '#1A1816', '#FFFFFF'],
    defaultConfig: BAKERY_CONFIG,
    previewImageUrl: 'https://images.unsplash.com/photo-1509440159596-0249088772ff?auto=format&fit=crop&w=800&q=80',
  },
  {
    id: 'forma-interior',
    name: 'Forma Studio',
    category: 'Luxury Interior & Architecture',
    description: 'Quiet European luxury, generous proportion, residential project archives and consultation booking.',
    popularity: 'Trending',
    palette: ['#F2EDE8', '#1A1816', '#C4854A', '#E8DDD4', '#FFFFFF'],
    defaultConfig: INTERIOR_CONFIG,
    previewImageUrl: 'https://images.unsplash.com/photo-1600585154340-be6161a56a0c?auto=format&fit=crop&w=800&q=80',
  },
  {
    id: 'prism-photography',
    name: 'Prism Photography',
    category: 'Fine Art & Editorial Photography',
    description: 'Intimate dark editorial canvas, medium-format masonry folio, lightbox and collection commission tiers.',
    popularity: 'Featured',
    palette: ['#0D0B09', '#F5F2EE', '#C9B99A', '#1C1917', '#FFFFFF'],
    defaultConfig: PHOTOGRAPHY_CONFIG,
    previewImageUrl: 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?auto=format&fit=crop&w=800&q=80',
  },
];

export function templateCreateData(template: (typeof TEMPLATE_CATALOG)[number]): Prisma.TemplateCreateManyInput {
  return {
    ...template,
    palette: template.palette as Prisma.InputJsonValue,
    defaultConfig: template.defaultConfig as unknown as Prisma.InputJsonValue,
  };
}

/** Inserts catalogue templates that are not in the database yet. Existing templates are left as they are. */
export async function ensureTemplates(prisma: PrismaClient): Promise<number> {
  const { count } = await prisma.template.createMany({
    data: TEMPLATE_CATALOG.map(templateCreateData),
    skipDuplicates: true,
  });
  return count;
}
