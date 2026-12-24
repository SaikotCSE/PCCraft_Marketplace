// categories — helpers for the category tree of `GET /categories/`.

/** Every category of the tree in one list, parents before their children. */
export const flattenCategories = (tree = []) =>
  tree.flatMap((node) => [node, ...flattenCategories(node.children)]);

/** From the top of the tree down to a category; empty when it isn't there. */
export const categoryPath = (tree = [], slug) => {
  for (const node of tree) {
    if (node.slug === slug) return [node];
    const below = categoryPath(node.children, slug);
    if (below.length > 0) return [node, ...below];
  }
  return [];
};
