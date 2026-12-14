import { Fragment, type ReactNode } from 'react';
import { cms } from '@/lib/cms';
import type { Section } from '@/lib/pages';
import { sanitizeRichText } from '@/lib/sanitize';

/*
 * One component per section type (the flexible field's layouts). A page from
 * NodePress is drawn by looking each of its sections up here, so editors can add,
 * reorder, duplicate and publish pages without a code change. To add a section
 * type: add the layout to the page type in NodePress, then a component here.
 * Layouts match the "Website" and "Agency" starter templates.
 */

const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v : undefined);
const image = (v: any) => str(v) ?? str(v?.url);

/** A Link field (`{ url, title, target }`); older sections may have a label + URL pair instead. */
function readLink(link: any, label?: unknown, url?: unknown): { url: string; text: string; newTab: boolean } | null {
  const href = str(link?.url) ?? str(url);
  if (!href) return null;
  return { url: href, text: str(link?.title) ?? str(label) ?? href, newTab: link?.target === '_blank' };
}

function Button({ link }: { link: ReturnType<typeof readLink> }) {
  if (!link) return null;
  return (
    <a className="button" href={link.url} {...(link.newTab ? { target: '_blank', rel: 'noopener noreferrer' } : {})}>
      {link.text}
    </a>
  );
}

const SECTIONS: Record<string, (s: Section) => ReactNode> = {
  hero: (s) => {
    const img = image(s.image);
    return (
      <section className="section hero">
        {str(s.heading) && <h1>{str(s.heading)}</h1>}
        {str(s.subheading) && <p className="lead">{str(s.subheading)}</p>}
        <Button link={readLink(s.button)} />
        {img && <img src={cms.imageUrl(img, { w: 1200, format: 'auto' })} alt="" />}
      </section>
    );
  },
  text: (s) => (
    <section className="section">
      {str(s.heading) && <h2>{str(s.heading)}</h2>}
      <div className="body" dangerouslySetInnerHTML={{ __html: sanitizeRichText(str(s.body)) }} />
    </section>
  ),
  image_text: (s) => {
    const img = image(s.image);
    return (
      <section className={`section image-text${s.image_side === 'right' ? ' image-right' : ''}`}>
        {img && <img src={cms.imageUrl(img, { w: 800, format: 'auto' })} alt={str(s.image_alt) ?? ''} loading="lazy" />}
        <div>
          {str(s.heading) && <h2>{str(s.heading)}</h2>}
          <div className="body" dangerouslySetInnerHTML={{ __html: sanitizeRichText(str(s.body)) }} />
        </div>
      </section>
    );
  },
  cta: (s) => (
    <section className="section cta">
      {str(s.heading) && <h2>{str(s.heading)}</h2>}
      {str(s.text) && <p>{str(s.text)}</p>}
      <Button link={readLink(s.button, s.button_label, s.button_url)} />
    </section>
  ),
  faq: (s) => {
    const items = Array.isArray(s.items) ? (s.items as any[]) : [];
    return (
      <section className="section faq">
        {str(s.heading) && <h2>{str(s.heading)}</h2>}
        {items.map((item, i) => (
          <details key={item?._id ?? i}>
            <summary>{str(item?.question)}</summary>
            <div className="body" dangerouslySetInnerHTML={{ __html: sanitizeRichText(str(item?.answer)) }} />
          </details>
        ))}
      </section>
    );
  },
};

/** A page's sections in order. Unknown section types are skipped (with a note while developing). */
export function Sections({ sections }: { sections: Section[] }) {
  return sections.map((section, i) => {
    const draw = section._layout ? SECTIONS[section._layout] : undefined;
    if (draw) return <Fragment key={section._key ?? i}>{draw(section)}</Fragment>;
    if (process.env.NODE_ENV !== 'production') {
      return (
        <p key={i} className="notice muted">
          No component for the section type <code>{section._layout ?? '(none)'}</code> — add one in components/Sections.tsx.
        </p>
      );
    }
    return null;
  });
}
