import large from '@/assets/brand/oures-nadhaf-logo.webp';
import small from '@/assets/brand/oures-nadhaf-logo-160.webp';
import { useApp } from '@/store/appStore';
import { cn } from '@/lib/cn';

/**
 * Official logo of OUReS NADHAF, unmodified except that the area outside its ring is transparent. It always sits on white,
 * its own background, and keeps its square proportions.
 */
export function BrandLogo({ size, className }: { size: number; className?: string }) {
  const { t } = useApp();
  return <img src={size > 80 ? large : small} width={size} height={size} alt={t('env.logoAlt')} style={{ width: size, height: size }} className={cn('shrink-0 rounded-full bg-white object-contain', className)} />;
}
