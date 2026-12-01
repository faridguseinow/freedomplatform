import { useLayoutEffect } from 'react'
import { holdSplash } from './splash'

/** Держит заставку запуска, пока смонтирован компонент полноэкранной загрузки. */
export function useHoldSplash() {
  useLayoutEffect(() => holdSplash(), [])
}
