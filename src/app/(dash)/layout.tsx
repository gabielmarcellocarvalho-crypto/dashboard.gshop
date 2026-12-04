import { Suspense } from 'react'
import { PeriodoProvider } from '@/hooks/periodo'
import Shell from '@/components/Shell'

export default function DashLayout({ children }: { children: React.ReactNode }) {
  return <Suspense><PeriodoProvider><Shell>{children}</Shell></PeriodoProvider></Suspense>
}
