export const SET_UP = '/studio/stock/add';

/** Opens one of the setup questions for an ingredient, so Back goes a question back and a reload stays put. */
export const setUpHref = (step: 'amount' | 'dishes', ingredientId: string): string => `${SET_UP}?${step}=${encodeURIComponent(ingredientId)}`;
