import React, { useState } from 'react';
import { WebsiteTemplate } from '../types.ts';
import { ArrowRight, Eye, Sparkles, X, ExternalLink } from 'lucide-react';
import { api } from '../services/api.ts';

interface TemplatesViewProps {
  templates: WebsiteTemplate[];
  onSelectTemplate: (template: WebsiteTemplate) => void;
}

const TEMPLATE_PREVIEWS: Record<string, { heroImg: string; name: string; description: string; previewSlug: string }> = {
  'boutique-chic': {
    heroImg: 'https://images.unsplash.com/photo-1544441893-675973e31985?auto=format&fit=crop&w=800&q=80',
    name: 'Minimal Editorial Store',
    description: 'Minimalist fashion store with clean serif typography and warm terracotta accents.',
    previewSlug: 'aurelia-boutique',
  },
  'domaine-winery': {
    heroImg: 'https://images.unsplash.com/photo-1506377247377-2a5b3b417ebb?auto=format&fit=crop&w=800&q=80',
    name: 'Vineyard & Winery',
    description: 'Warm vineyard layout with wine listings, tasting hours, and booking form.',
    previewSlug: 'domaine-winery',
  },
  'levain-bakery': {
    heroImg: 'https://images.unsplash.com/photo-1509440159596-0249088772ff?auto=format&fit=crop&w=800&q=80',
    name: 'Artisan Bakery',
    description: 'Warm-toned bakery store featuring daily menu items, hours, and preorder info.',
    previewSlug: 'levain-sourdough',
  },
  'forma-interior': {
    heroImg: 'https://images.unsplash.com/photo-1600585154340-be6161a56a0c?auto=format&fit=crop&w=800&q=80',
    name: 'Modern Architecture Portfolio',
    description: 'Clean architectural portfolio for residential projects, services, and consultations.',
    previewSlug: 'forma-studio',
  },
  'prism-photography': {
    heroImg: 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?auto=format&fit=crop&w=800&q=80',
    name: 'Editorial Photography Portfolio',
    description: 'Dark gallery portfolio with photo collections, lightbox viewer, and booking form.',
    previewSlug: 'prism-photo',
  },
  'kanso-ceramics': {
    heroImg: 'https://images.unsplash.com/photo-1578749556568-bc2c40e68b61?auto=format&fit=crop&w=800&q=80',
    name: 'Earthy Ceramic Store',
    description: 'Warm earth-toned storefront built for handmade ceramics and home goods.',
    previewSlug: 'kanso-living',
  },
  'solis-portfolio': {
    heroImg: 'https://images.unsplash.com/photo-1600585154340-be6161a56a0c?auto=format&fit=crop&w=800&q=80',
    name: 'Creative Studio Portfolio',
    description: 'Clean grid portfolio for design studios, creative teams, and showcases.',
    previewSlug: 'solis-portfolio',
  },
};

export const TemplatesView: React.FC<TemplatesViewProps> = ({
  templates,
  onSelectTemplate,
}) => {
  const [selectedCategory, setSelectedCategory] = useState<string>('All');
  const [previewingTemplate, setPreviewingTemplate] = useState<WebsiteTemplate | null>(null);

  const categories = ['All', ...Array.from(new Set(templates.map((t) => t.category)))];

  const filtered = selectedCategory === 'All'
    ? templates
    : templates.filter((t) => t.category === selectedCategory);

  return (
    <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 py-8">
      
      {/* Header */}
      <div className="mb-8 text-center sm:text-left sm:flex sm:items-center sm:justify-between border-b border-[#DCE0F5] pb-6">
        <div>
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#AF4418]/10 text-[#AF4418] text-xs font-bold mb-2">
            <Sparkles className="w-3.5 h-3.5" />
            <span>{templates.length} Website Templates</span>
          </div>
          <h2 className="font-serif text-3xl font-bold text-[#1E1C24]">Start With a Design</h2>
          <p className="text-sm text-[#3F2B27] mt-1.5 max-w-2xl">
            Choose a template that fits your business and start building.
          </p>
        </div>
      </div>

      {/* Category Filter Pills */}
      <div className="flex gap-2 overflow-x-auto pb-4 mb-6 scrollbar-none">
        {categories.map((cat) => (
          <button
            key={cat}
            type="button"
            onClick={() => setSelectedCategory(cat)}
            className={`whitespace-nowrap px-4 py-2 rounded-xl text-xs font-semibold transition-all ${
              selectedCategory === cat
                ? 'bg-[#1E1C24] text-white shadow-sm'
                : 'bg-white border border-[#DCE0F5] text-[#646074] hover:text-[#1E1C24] hover:bg-[#F2F3FB]'
            }`}
          >
            {cat}
          </button>
        ))}
      </div>

      {/* Templates Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
        {filtered.map((tpl) => {
          const previewMeta = TEMPLATE_PREVIEWS[tpl.id];
          const displayName = previewMeta?.name || tpl.name;
          const displayDescription = previewMeta?.description || tpl.description;
          const displayTemplate = { ...tpl, name: displayName, description: displayDescription };

          return (
            <div
              key={tpl.id}
              className="group rounded-3xl border border-[#DCE0F5] bg-[#FFFFFF] overflow-hidden p-5 transition-all duration-300 hover:border-[#AF4418]/50 hover:shadow-xl hover:shadow-[#AF4418]/5 flex flex-col justify-between"
            >
              <div>
                {/* Header Category */}
                <div className="flex items-center justify-between mb-3">
                  <span className="text-xs font-semibold text-[#646074]">{tpl.category}</span>
                </div>

                {/* Visual Preview Card */}
                <div className="aspect-[16/10] w-full rounded-2xl overflow-hidden border border-[#DCE0F5] bg-stone-100 relative mb-4 shadow-inner group-hover:scale-[1.01] transition-transform">
                  <img
                    src={previewMeta?.heroImg || 'https://images.unsplash.com/photo-1544441893-675973e31985?auto=format&fit=crop&w=800&q=80'}
                    alt={displayName}
                    className="w-full h-full object-cover"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-black/40 via-transparent to-transparent flex flex-col justify-between p-4 text-white">
                    <div className="flex justify-between items-center">
                      <div className="flex gap-1.5 bg-black/40 backdrop-blur-md px-2 py-1 rounded-full border border-white/20">
                        {tpl.palette.map((color, i) => (
                          <span
                            key={i}
                            className="h-3 w-3 rounded-full border border-white/30"
                            style={{ backgroundColor: color }}
                            title={color}
                          />
                        ))}
                      </div>
                      <button
                        type="button"
                        onClick={() => setPreviewingTemplate(displayTemplate)}
                        className="bg-white/90 backdrop-blur-md text-[#1E1C24] hover:bg-white text-[11px] font-bold px-2.5 py-1 rounded-full shadow-xs flex items-center gap-1 transition-transform hover:scale-105"
                      >
                        <Eye className="w-3 h-3 text-[#AF4418]" />
                        <span>Quick Look</span>
                      </button>
                    </div>
                  </div>
                </div>

                {/* Title & Description */}
                <h3 className="font-serif text-lg font-bold text-[#1E1C24] group-hover:text-[#AF4418] transition-colors">
                  {displayName}
                </h3>
                <p className="text-xs text-[#646074] mt-1.5 leading-relaxed line-clamp-2">
                  {displayDescription}
                </p>
              </div>

              {/* Action Buttons */}
              <div className="mt-6 pt-4 border-t border-[#DCE0F5] flex items-center justify-between gap-2">
                <a
                  href={api.getTemplatePreviewUrl(tpl.id)}
                  target="_blank"
                  rel="noreferrer"
                  className="text-xs font-semibold text-[#646074] hover:text-[#AF4418] flex items-center gap-1 transition-colors"
                >
                  <span>Live Storefront</span>
                  <ExternalLink className="w-3 h-3" />
                </a>

                <button
                  type="button"
                  onClick={() => onSelectTemplate(displayTemplate)}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#AF4418] px-4 py-2 text-xs font-bold text-[#FFFFFF] hover:bg-[#963810] shadow-sm transition-all hover:scale-105"
                >
                  <span>Use Template</span>
                  <ArrowRight className="h-3 w-3 text-[#FFFFFF]" />
                </button>
              </div>
            </div>
          );
        })}
      </div>

      {/* ─── Quick Look Modal ─── */}
      {previewingTemplate && (
        <div
          className="fixed inset-0 bg-black/60 z-50 backdrop-blur-sm flex items-center justify-center p-4 sm:p-6"
          onClick={() => setPreviewingTemplate(null)}
        >
          <div
            className="bg-white rounded-3xl max-w-2xl w-full p-6 sm:p-8 shadow-2xl space-y-6 relative"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => setPreviewingTemplate(null)}
              className="absolute top-5 right-5 text-gray-400 hover:text-gray-700"
            >
              <X className="w-6 h-6" />
            </button>

            <div>
              <span className="text-xs font-bold uppercase tracking-wider text-[#AF4418]">
                {previewingTemplate.category}
              </span>
              <h2 className="font-serif text-2xl sm:text-3xl font-bold text-[#1E1C24] mt-1">
                {previewingTemplate.name}
              </h2>
              <p className="text-xs sm:text-sm text-[#646074] mt-2 leading-relaxed">
                {previewingTemplate.description}
              </p>
            </div>

            <div className="aspect-[16/9] rounded-2xl overflow-hidden border border-[#DCE0F5] relative shadow-inner">
              <img
                src={TEMPLATE_PREVIEWS[previewingTemplate.id]?.heroImg || 'https://images.unsplash.com/photo-1544441893-675973e31985?auto=format&fit=crop&w=800&q=80'}
                alt={previewingTemplate.name}
                className="w-full h-full object-cover"
              />
            </div>

            <div className="pt-4 border-t border-[#DCE0F5] flex items-center justify-between">
              <a
                href={api.getTemplatePreviewUrl(previewingTemplate.id)}
                target="_blank"
                rel="noreferrer"
                className="text-xs font-semibold text-[#AF4418] hover:underline flex items-center gap-1.5"
              >
                <span>Open Fullscreen Storefront</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </a>

              <div className="flex gap-3">
                <button
                  type="button"
                  onClick={() => setPreviewingTemplate(null)}
                  className="px-4 py-2 rounded-xl border border-[#DCE0F5] text-xs font-semibold text-[#646074] hover:bg-gray-50"
                >
                  Close
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const tpl = previewingTemplate;
                    setPreviewingTemplate(null);
                    onSelectTemplate(tpl);
                  }}
                  className="btn-primary px-5 py-2 rounded-xl text-xs font-bold shadow-md"
                >
                  Use This Template
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

    </div>
  );
};
