import {
  PositionPreset,
  type Position,
  type PositionPresetValue,
  type WindowSize
} from '../types/layer'
import { THEME_COLOR_TYPES, THEME_SIZES, THEME_VAR_PREFIX } from '../core/theme-tokens'
import type {
  LayerComponentSize,
  LayerTheme,
  LayerThemeColors,
  LayerThemeConfig,
  LayerThemeVars
} from '../types/theme'
import type { LocaleMessages } from '../i18n'

export interface ModuleOptions {
  footer?: boolean | string
  shade?: boolean
  shadeClose?: boolean
  maxWidth?: string
  maxHeight?: string
  size?: WindowSize
  location?: Position | PositionPreset | PositionPresetValue
  teleport?: string
  max?: boolean
  min?: boolean
  close?: boolean
  closeOnOk?: boolean
  closeOnEsc?: boolean
  trapFocus?: boolean
  restoreFocus?: boolean
  banner?: boolean
  /**
   * 是否自动把库样式注入到 Nuxt 的 CSS 列表，默认 true。
   *
   * 宿主需要控制样式加载顺序（例如在其后加载自己的适配层）时设为 false，
   * 并在 nuxt.config.ts 的 css 中自行登记 'vue-lite-layer/style.css'。
   */
  css?: boolean
  i18n?: { locale?: string; messages?: LocaleMessages }
  theme?: LayerTheme
}

type ModuleOptionsRecord = Record<string, unknown>
type SerializablePrimitive = string | number | boolean | null
type SerializableValue =
  SerializablePrimitive | SerializableValue[] | { [key: string]: SerializableValue }

const POSITION_PRESET_VALUES = new Set<string>(Object.values(PositionPreset))
const THEME_SIZES_SET = new Set<string>(THEME_SIZES)
const THEME_COLOR_TYPES_SET = new Set<string>(THEME_COLOR_TYPES)

const warnInvalidOption = (path: string, expected: string): void => {
  console.warn(
    `[vue-lite-layer/nuxt] vueLiteLayer.${path} must be ${expected} in nuxt.config or runtimeConfig.public.`
  )
}

const isPlainObject = (value: unknown): value is ModuleOptionsRecord => {
  if (value === null || typeof value !== 'object') return false
  const prototype = Object.getPrototypeOf(value)
  return prototype === Object.prototype || prototype === null
}

const toOptionsRecord = (options: unknown): ModuleOptionsRecord | undefined => {
  return isPlainObject(options) ? options : undefined
}

const isSerializableValue = (value: unknown): value is SerializableValue => {
  if (value === null) return true

  if (typeof value === 'number') {
    return Number.isFinite(value)
  }

  if (typeof value === 'string' || typeof value === 'boolean') {
    return true
  }

  if (Array.isArray(value)) {
    return value.every(isSerializableValue)
  }

  if (!isPlainObject(value)) return false

  return Object.values(value).every(isSerializableValue)
}

const cloneSerializableValue = (value: SerializableValue): SerializableValue => {
  if (Array.isArray(value)) {
    return value.map(cloneSerializableValue)
  }

  if (isPlainObject(value)) {
    return Object.fromEntries(
      Object.entries(value).map(([key, entryValue]) => [
        key,
        cloneSerializableValue(entryValue as SerializableValue)
      ])
    )
  }

  return value
}

const isFooterOption = (value: unknown): value is ModuleOptions['footer'] => {
  return typeof value === 'boolean' || typeof value === 'string'
}

const isBooleanOption = (value: unknown): value is boolean => {
  return typeof value === 'boolean'
}

const isStringOption = (value: unknown): value is string => {
  return typeof value === 'string'
}

const pickWindowSize = (value: unknown): WindowSize | undefined => {
  if (!isPlainObject(value)) return undefined

  const entries = Object.entries(value)
  const hasExpectedShape = entries.every(([key, entryValue]) => {
    return (key === 'width' || key === 'height') && typeof entryValue === 'string'
  })

  if (!hasExpectedShape) return undefined

  return {
    ...(typeof value.width === 'string' ? { width: value.width } : {}),
    ...(typeof value.height === 'string' ? { height: value.height } : {})
  }
}

const pickPosition = (value: unknown): Position | undefined => {
  if (!isPlainObject(value)) return undefined

  const entries = Object.entries(value)
  const hasExpectedShape =
    entries.length === 2 &&
    entries.every(([key, entryValue]) => {
      return (key === 'top' || key === 'left') && typeof entryValue === 'string'
    })

  if (!hasExpectedShape || typeof value.top !== 'string' || typeof value.left !== 'string') {
    return undefined
  }

  return { top: value.top, left: value.left }
}

const pickLocation = (value: unknown): ModuleOptions['location'] => {
  if (typeof value === 'string' && POSITION_PRESET_VALUES.has(value)) {
    return value as PositionPreset
  }

  return pickPosition(value)
}

const isLocaleMessages = (messages: unknown): messages is LocaleMessages => {
  if (!isPlainObject(messages)) return false

  return Object.values(messages).every((message) => {
    return isPlainObject(message) && isSerializableValue(message)
  })
}

const cloneLocaleMessages = (messages: LocaleMessages): LocaleMessages => {
  return Object.fromEntries(
    Object.entries(messages).map(([locale, message]) => {
      return [locale, cloneSerializableValue(message as SerializableValue)]
    })
  ) as LocaleMessages
}

const pickSerializableI18n = (i18n: unknown): ModuleOptions['i18n'] => {
  if (!isPlainObject(i18n)) return undefined

  const localeOption = typeof i18n.locale === 'string' ? { locale: i18n.locale } : {}
  const messagesOption = isLocaleMessages(i18n.messages)
    ? { messages: cloneLocaleMessages(i18n.messages) }
    : {}
  const serializableI18n = { ...localeOption, ...messagesOption }

  if (Object.keys(serializableI18n).length === 0) return undefined

  return serializableI18n
}

/** 只保留可序列化且合法的主题配置 / Keep only serializable, valid theme config */
const pickTheme = (theme: unknown): LayerTheme | undefined => {
  if (typeof theme === 'string') return theme.trim() || undefined
  if (!isPlainObject(theme)) return undefined

  const picked: LayerThemeConfig = {}

  if (typeof theme.mode === 'string' && theme.mode.trim()) {
    picked.mode = theme.mode.trim()
  }

  if (typeof theme.size === 'string' && THEME_SIZES_SET.has(theme.size)) {
    picked.size = theme.size as LayerComponentSize
  }

  if (isPlainObject(theme.colors)) {
    const colors: LayerThemeColors = {}
    for (const [type, value] of Object.entries(theme.colors)) {
      if (!THEME_COLOR_TYPES_SET.has(type)) continue
      if (typeof value !== 'string' || !value.trim()) continue
      colors[type as keyof LayerThemeColors] = value
    }
    if (Object.keys(colors).length > 0) picked.colors = colors
  }

  if (isPlainObject(theme.vars)) {
    const vars: LayerThemeVars = {}
    for (const [name, value] of Object.entries(theme.vars)) {
      if (!name.startsWith(THEME_VAR_PREFIX)) continue
      if (typeof value !== 'string' || !value.trim()) continue
      vars[name as keyof LayerThemeVars] = value
    }
    if (Object.keys(vars).length > 0) picked.vars = vars
  }

  return Object.keys(picked).length > 0 ? picked : undefined
}

const isThemeOption = (value: unknown): boolean => {
  return typeof value === 'string' || isPlainObject(value)
}

interface ModuleOptionRule {
  key: keyof ModuleOptions | 'css'
  expected: string
  isValid: (value: unknown) => boolean
  /** Build-time only options stay out of runtimeConfig. */
  serialize?: boolean
  pick?: (value: unknown) => unknown
}

/**
 * Single source of truth for module option validation and serialization.
 * Adding an option means adding one row here (plus its type in ModuleOptions),
 * instead of touching three parallel if/spread chains.
 */
const MODULE_OPTION_RULES: readonly ModuleOptionRule[] = [
  { key: 'footer', expected: 'boolean or string', isValid: isFooterOption },
  { key: 'shade', expected: 'a boolean', isValid: isBooleanOption },
  { key: 'shadeClose', expected: 'a boolean', isValid: isBooleanOption },
  { key: 'maxWidth', expected: 'a string', isValid: isStringOption },
  { key: 'maxHeight', expected: 'a string', isValid: isStringOption },
  {
    key: 'size',
    expected: 'an object with optional string width and height',
    isValid: (value) => pickWindowSize(value) !== undefined,
    pick: pickWindowSize
  },
  {
    key: 'location',
    expected: 'a PositionPreset value or an object with string top and left',
    isValid: (value) => pickLocation(value) !== undefined,
    pick: pickLocation
  },
  { key: 'teleport', expected: 'a string', isValid: isStringOption },
  { key: 'max', expected: 'a boolean', isValid: isBooleanOption },
  { key: 'min', expected: 'a boolean', isValid: isBooleanOption },
  { key: 'close', expected: 'a boolean', isValid: isBooleanOption },
  { key: 'closeOnOk', expected: 'a boolean', isValid: isBooleanOption },
  { key: 'closeOnEsc', expected: 'a boolean', isValid: isBooleanOption },
  { key: 'trapFocus', expected: 'a boolean', isValid: isBooleanOption },
  { key: 'restoreFocus', expected: 'a boolean', isValid: isBooleanOption },
  { key: 'banner', expected: 'a boolean', isValid: isBooleanOption },
  { key: 'css', expected: 'a boolean', isValid: isBooleanOption, serialize: false },
  { key: 'i18n', expected: 'an object', isValid: isPlainObject, pick: pickSerializableI18n },
  {
    key: 'theme',
    expected: 'a theme name string or an object',
    isValid: isThemeOption,
    pick: pickTheme
  }
]

export const pickSerializableModuleOptions = (options: unknown): ModuleOptions => {
  const optionsRecord = toOptionsRecord(options)
  if (optionsRecord === undefined) return {}

  const picked: Record<string, unknown> = {}
  for (const rule of MODULE_OPTION_RULES) {
    if (rule.serialize === false) continue
    const value = optionsRecord[rule.key]
    if (value === undefined || !rule.isValid(value)) continue
    const pickedValue = rule.pick ? rule.pick(value) : value
    if (pickedValue !== undefined) picked[rule.key] = pickedValue
  }

  return picked as ModuleOptions
}

const warnInvalidI18n = (i18n: ModuleOptionsRecord): void => {
  if (i18n.locale !== undefined && !isStringOption(i18n.locale)) {
    warnInvalidOption('i18n.locale', 'a string')
  }
  if (i18n.messages !== undefined && !isLocaleMessages(i18n.messages)) {
    warnInvalidOption('i18n.messages', 'a JSON-serializable locale messages object')
  }
}

const warnInvalidTheme = (theme: unknown): void => {
  if (typeof theme === 'string' || !isPlainObject(theme)) return

  if (theme.mode !== undefined && !isStringOption(theme.mode)) {
    warnInvalidOption('theme.mode', 'a string')
  }

  if (theme.size !== undefined && (!isStringOption(theme.size) || !THEME_SIZES_SET.has(theme.size))) {
    warnInvalidOption('theme.size', "'small', 'default' or 'large'")
  }

  if (theme.colors !== undefined && !isPlainObject(theme.colors)) {
    warnInvalidOption('theme.colors', 'an object')
  } else if (isPlainObject(theme.colors)) {
    for (const [type, value] of Object.entries(theme.colors)) {
      if (!THEME_COLOR_TYPES_SET.has(type)) {
        warnInvalidOption(`theme.colors.${type}`, 'a known semantic color type')
      } else if (!isStringOption(value)) {
        warnInvalidOption(`theme.colors.${type}`, 'a string')
      }
    }
  }

  if (theme.vars !== undefined && !isPlainObject(theme.vars)) {
    warnInvalidOption('theme.vars', 'an object')
  } else if (isPlainObject(theme.vars)) {
    for (const [name, value] of Object.entries(theme.vars)) {
      if (!name.startsWith(THEME_VAR_PREFIX)) {
        warnInvalidOption('theme.vars', `CSS variables starting with '${THEME_VAR_PREFIX}'`)
      } else if (!isStringOption(value)) {
        warnInvalidOption(`theme.vars.${name}`, 'a string')
      }
    }
  }
}

export const warnUnsupportedModuleOptions = (options: unknown): void => {
  if (options === undefined) return

  const optionsRecord = toOptionsRecord(options)
  if (optionsRecord === undefined) {
    warnInvalidOption('config', 'an object')
    return
  }

  for (const rule of MODULE_OPTION_RULES) {
    const value = optionsRecord[rule.key]
    if (value === undefined) continue

    if (!rule.isValid(value)) {
      warnInvalidOption(rule.key, rule.expected)
      continue
    }

    if (rule.key === 'i18n' && isPlainObject(value)) {
      warnInvalidI18n(value)
    } else if (rule.key === 'theme') {
      warnInvalidTheme(value)
    }
  }
}
