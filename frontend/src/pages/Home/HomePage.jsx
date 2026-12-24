// HomePage — landing page. Sections with nothing to show leave themselves out.
import PageMeta from '@components/common/PageMeta';
import RecommendationCarousel from '@components/recommendation/RecommendationCarousel';
import { useAuthStore } from '@context/useAuthStore';
import { paths } from '@routes/routePaths';
import { recommendationService } from '@services/recommendationService';
import { getSessionKey } from '@utils/sessionKey';

import HomeBento from './HomeBento';
import HomeBrandStrip from './HomeBrandStrip';
import HomeComboBuilder from './HomeComboBuilder';
import HomeComponentsHubCarousel from './HomeComponentsHubCarousel';
import HomeDealsCarousel from './HomeDealsCarousel';
import HomeFeatureStrip from './HomeFeatureStrip';
import HomeHero from './HomeHero';
import HomePCBuilderPromo from './HomePCBuilderPromo';

const HomePage = () => {
  const userId = useAuthStore((s) => (s.isAuthenticated ? s.user?.id : null));

  return (
    <div className="flex flex-col">
      <PageMeta title="PC parts, laptops and accessories in Bangladesh" path={paths.home()} />
      <HomeHero />
      <HomeBento />
      <HomeFeatureStrip />
      <HomeDealsCarousel />
      <RecommendationCarousel
        title="Trending now"
        fetchFn={() => recommendationService.getTrending({ limit: 10 })}
      />
      <HomeComponentsHubCarousel />
      {userId && (
        <RecommendationCarousel
          key={`for-${userId}`}
          title="Recommended for you"
          fetchFn={() => recommendationService.getPersonalized({ limit: 10 })}
        />
      )}
      <RecommendationCarousel
        key={`seen-${userId}`}
        title="Recently viewed"
        fetchFn={() =>
          recommendationService.getRecentlyViewed({ limit: 10, sessionKey: getSessionKey() })
        }
      />
      <HomeComboBuilder />
      <HomePCBuilderPromo />
      <HomeBrandStrip />
    </div>
  );
};

export default HomePage;
