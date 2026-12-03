import { Reveal } from '@/components/motion/reveal'
import { FinalCtaSection } from '@/features/home/components/final-cta-section'
import { FirstVisitIntroWrapper } from '@/features/home/components/first-visit-intro'
import { HeroSection } from '@/features/home/components/hero-section'
import { HowItWorksSection } from '@/features/home/components/how-it-works-section'
import { ProblemSection } from '@/features/home/components/problem-section'
import { SolutionSection } from '@/features/home/components/solution-section'
import { UseCasesSection } from '@/features/home/components/use-cases-section'
import { useDocumentTitle } from '@/hooks/use-document-title'

function HomePage() {
  useDocumentTitle('Climate intelligence for everyday decisions')

  return (
    <>
      <FirstVisitIntroWrapper />
      <HeroSection />
      <Reveal>
        <ProblemSection />
      </Reveal>
      <Reveal>
        <SolutionSection />
      </Reveal>
      <Reveal>
        <HowItWorksSection />
      </Reveal>
      <Reveal>
        <UseCasesSection />
      </Reveal>
      <Reveal>
        <FinalCtaSection />
      </Reveal>
    </>
  )
}

export { HomePage }
