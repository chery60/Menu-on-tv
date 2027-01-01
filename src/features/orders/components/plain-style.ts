/**
 * What a page with no stylesheet looks like. Finding a button by its name asks for the style of everything in it, and jsdom works
 * out all of it each time: nine tenths of a test's work, enough to run it out of time on a busy Mac. For `vi.stubGlobal('getComputedStyle', plainStyle)`.
 */
export const plainStyle = (element: Element): CSSStyleDeclaration => {
  const isAway = element.hasAttribute('hidden') || (element.tagName === 'DIALOG' && !element.hasAttribute('open'));
  const style: Record<string, string> = { display: isAway ? 'none' : 'block', visibility: 'visible' };
  return { ...style, getPropertyValue: (name: string) => style[name] ?? '' } as unknown as CSSStyleDeclaration;
};
