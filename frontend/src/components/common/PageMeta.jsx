// PageMeta — what search engines and browser tabs read about a public page.
//
//   title        without the shop's name, which is added
//   description  one or two sentences; the shop's own if there is none
//   path         the page's one true address, without filters and page numbers
//   hidden       keep the page out of search results
//   data         facts about it for machines, see utils/structuredData
import { useEffect } from 'react';

import { usePageTitle } from '@hooks/usePageTitle';

const PageMeta = ({ title, description, path, hidden = false, data }) => {
  usePageTitle(`${title} · PCCraft`);

  useEffect(() => {
    const tag = document.querySelector('meta[name="description"]');
    if (!tag || !description) return undefined;
    const before = tag.content;
    tag.content = description;
    return () => {
      tag.content = before;
    };
  }, [description]);

  // React moves the first two into the head of the document.
  return (
    <>
      {path && <link rel="canonical" href={window.location.origin + path} />}
      {hidden && <meta name="robots" content="noindex" />}
      {data && <script type="application/ld+json">{JSON.stringify(data)}</script>}
    </>
  );
};

export default PageMeta;
