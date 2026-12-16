+/* eslint-disable @next/next/no-img-element -- Build-time WebP variants with native responsive selection. */
import { responsiveImage } from '@/lib/responsive-images';

export default function SiteLogo() {
  return (
    <img
      className="homepage-logo"
      {...responsiveImage('/assets/poetio-balloons.png')}
      sizes="(max-width:760px) 140px, 204px"
      alt="Poetio"
      width={2048}
      height={683}
      loading="eager"
      fetchPriority="high"
      decoding="async"
    />
  );
}
