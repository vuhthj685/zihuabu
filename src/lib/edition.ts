// Set only on the owner's deployment. Upstream installations retain their original account routes.
export const personalEdition = process.env.NEXT_PUBLIC_SUBCANVAS_EDITION === "personal"
export const browserEdition = process.env.NEXT_PUBLIC_SUBCANVAS_BROWSER === "1"
