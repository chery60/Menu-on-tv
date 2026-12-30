'use client';

import { useEffect, useRef, useState } from 'react';
import type { GuestCategory, GuestDish, GuestMenu } from '../../contract';
import { DishRow } from './dish-row';
import { Hindi } from './parts';
import type { Ordering } from './use-ordering';

/** Which category is being read, and a way to jump to one. `top` is how much of the page the sticky row covers. */
export function useCategories(categories: readonly GuestCategory[], top: number) {
  const [current, setCurrent] = useState(categories[0]?.id ?? '');
  // A tapped category stays current until the guest scrolls: a short last one never reaches the top.
  const tapped = useRef(false);
  const ids = categories.map((category) => category.id).join(' ');
  useEffect(() => {
    const sections = ids.split(' ').flatMap((id) => document.getElementById(`c-${id}`) ?? []);
    const seen = new Map<string, boolean>();
    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => seen.set(entry.target.id, entry.isIntersecting));
        // Above the first category (the name, the special) nothing is in view yet: that still reads as the first.
        const first = sections.find((section) => seen.get(section.id)) ?? (window.scrollY < window.innerHeight ? sections[0] : undefined);
        if (first && !tapped.current) setCurrent(first.id.slice(2));
      },
      { rootMargin: `-${top + 8}px 0px -60% 0px` },
    );
    sections.forEach((section) => observer.observe(section));
    return () => observer.disconnect();
  }, [ids, top]);
  useEffect(() => {
    const scrolling = (): void => {
      tapped.current = false;
    };
    window.addEventListener('wheel', scrolling, { passive: true });
    window.addEventListener('touchmove', scrolling, { passive: true });
    return () => {
      window.removeEventListener('wheel', scrolling);
      window.removeEventListener('touchmove', scrolling);
    };
  }, []);
  const jump = (id: string): void => {
    tapped.current = true;
    setCurrent(id);
    document.getElementById(`c-${id}`)?.scrollIntoView();
  };
  return { current, jump };
}

export function CategoryTabs({ categories, current, onJump }: { readonly categories: readonly GuestCategory[]; readonly current: string; readonly onJump: (id: string) => void }) {
  const row = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // Only this row scrolls; scrollIntoView would also move the page.
    const active = row.current?.querySelector<HTMLElement>('[aria-current]');
    if (row.current && active) row.current.scrollTo({ left: active.offsetLeft - 16, behavior: 'smooth' });
  }, [current]);
  return (
    <nav className="od-tabs" aria-label="Menu">
      <div ref={row}>
        {categories.map((category) => (
          <button key={category.id} type="button" aria-current={category.id === current ? 'true' : undefined} onClick={() => onJump(category.id)}>
            {category.name}
          </button>
        ))}
      </div>
    </nav>
  );
}

export function MenuList({ categories, ordering, onOpen }: { readonly categories: readonly GuestCategory[]; readonly ordering: Ordering; readonly onOpen: (dish: GuestDish) => void }) {
  return categories.map((category) => (
    <section key={category.id} id={`c-${category.id}`} className="od-category" aria-labelledby={`h-${category.id}`}>
      <h2 id={`h-${category.id}`} className="od-category-name">
        {category.name}
        <Hindi text={category.nameHi} />
      </h2>
      <ul>
        {category.dishes.map((dish) => (
          <DishRow key={dish.id} dish={dish} ordering={ordering} onOpen={onOpen} />
        ))}
      </ul>
    </section>
  ));
}

export function MenuFoot({ menu }: { readonly menu: GuestMenu }) {
  return (
    <footer className="od-foot">
      <p>Prices in ₹, taxes included.</p>
      {/* FSSAI's own words (MT-29). */}
      {menu.fssai ? <p>An average active adult requires 2,000 kcal energy per day, however, calorie needs may vary.</p> : null}
    </footer>
  );
}
