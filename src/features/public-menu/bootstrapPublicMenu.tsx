import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { PublicMenuPage } from './PublicMenuPage'

export function bootstrapPublicMenu(slug: string) {
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <PublicMenuPage slug={slug} />
    </StrictMode>,
  )
}
