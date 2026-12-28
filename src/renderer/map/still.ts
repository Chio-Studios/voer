const calm = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : undefined;

/** Everything is right at once: less motion is wanted, or nobody can see the window (`data-unseen`). */
export const isStill = () => calm?.matches === true || document.documentElement.hasAttribute('data-unseen');
