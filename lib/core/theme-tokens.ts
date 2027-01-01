import type { LayerComponentSize, LayerThemeColorType } from '@lib/types/theme'

/** Shared prefix for every CSS custom property the theme system understands. */
export const THEME_VAR_PREFIX = '--lite-layer-'

/** Semantic color slots accepted by both runtime theme resolution and Nuxt option picking. */
export const THEME_COLOR_TYPES: readonly LayerThemeColorType[] = [
  'primary',
  'success',
  'warning',
  'danger',
  'error',
  'info'
]

/** Component size presets accepted by the runtime and the Nuxt module. */
export const THEME_SIZES: readonly LayerComponentSize[] = ['small', 'default', 'large']
