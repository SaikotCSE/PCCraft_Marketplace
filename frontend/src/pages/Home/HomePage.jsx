// HomePage — landing page.
//
// Redesign modelled on Newegg's homepage layout. Sections, top → bottom:
//   1. HomePromoStrip            — thin utility ribbon (free delivery etc.)
//   2. HomeHero                  — copy + dual CTA + 3-slide banner carousel
//   3. HomeBento                 — category bento with PC Builder spotlight
//   4. HomeFeatureStrip          — 4-tile trust / value props
//   5. HomeDealsCarousel         — Today's Best Deals (Shell Shocker style)
//   6. Trending Now              — Module 7 global trending
//   7. HomeComponentsHubCarousel — PC Components Hub (multi-category rail)
//   8. Recommended For You       — Module 7 personalized (auth)
//   9. Recently Viewed           — Module 7 (auth)
//  10. HomeComboBuilder          — AMD vs Intel combo pickers
//  11. HomePCBuilderPromo        — compatibility engine spotlight
//  12. HomeBrandStrip            — lazy-loaded brand logos
//  13. HomeDownloadApp           — mobile-app CTA banner (footer-ish)
//
// Every async section uses its own skeleton/empty/error state. The
// three recommendation carousels reuse the existing
// `RecommendationCarousel` from Module 7 — no regressions.
import { usePageTitle } from '@hooks/usePageTitle';
import { useAuthStore } from '@context/useAuthStore';
import RecommendationCarousel from '@components/recommendation/RecommendationCarousel';
import { recommendationService } from '@services/recommendationService';
import { getSessionKey } from '@utils/sessionKey';

import HomePromoStrip from './HomePromoStrip';
import HomeHero from './HomeHero';
import HomeFeatureStrip from './HomeFeatureStrip';
import HomeBento from './HomeBento';
import HomeDealsCarousel from './HomeDealsCarousel';
import HomeComponentsHubCarousel from './HomeComponentsHubCarousel';
import HomeComboBuilder from './HomeComboBuilder';
import HomePCBuilderPromo from './HomePCBuilderPromo';
import HomeBrandStrip from './HomeBrandStrip';
import HomeDownloadApp from './HomeDownloadApp';

const HomePage = () => {
  usePageTitle('PCCraft Marketplace');
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const sessionKey = getSessionKey();

  return (
    <div className="flex flex-col">
      <HomePromoStrip />
      <HomeHero />

      <HomeBento />
      <HomeFeatureStrip />

      <HomeDealsCarousel />

      <RecommendationCarousel
        title="Trending Now"
        fetchFn={() => recommendationService.getTrending({ limit: 10 })}
      />

      <HomeComponentsHubCarousel />

      <RecommendationCarousel
        title="Recommended For You"
        fetchFn={() => recommendationService.getPersonalized({ limit: 10 })}
        hidden={!isAuthenticated}
      />

      <RecommendationCarousel
        title="Recently Viewed"
        fetchFn={() =>
          recommendationService.getRecentlyViewed({ limit: 10, sessionKey })
        }
        hidden={!isAuthenticated}
      />

      <HomeComboBuilder />
      <HomePCBuilderPromo />
      <HomeDownloadApp />
      <HomeBrandStrip />
    </div>
  );
};

export default HomePage;