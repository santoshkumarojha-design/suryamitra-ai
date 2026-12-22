import { useEffect, type ReactNode } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { ContactForm } from '../components/ContactForm'
import { LinkButton } from '../components/ui'
import { ARTICLES, FEATURES, STEPS } from '../content'

const Page = ({ title, lead, children }: { title: string; lead: string; children: ReactNode }) => (
  <div className="mx-auto max-w-5xl px-5 py-16 sm:py-20">
    <h1 className="max-w-3xl text-4xl leading-tight font-extrabold sm:text-5xl">{title}</h1>
    <p className="mt-5 max-w-2xl text-xl leading-relaxed text-muted">{lead}</p>
    <div className="mt-14">{children}</div>
  </div>
)
const Prose = ({ title, children }: { title: string; children: ReactNode }) => (
  <section className="grid gap-3 border-t border-line py-8 md:grid-cols-[16rem_1fr]">
    <h2 className="text-xl">{title}</h2>
    <div className="max-w-2xl space-y-4 leading-relaxed text-muted">{children}</div>
  </section>
)

export default function Info({ page }: { page: string }) {
  const { hash } = useLocation()
  useEffect(() => {
    if (hash) document.getElementById(hash.slice(1))?.scrollIntoView()
  }, [hash])

  if (page === 'about')
    return (
      <Page title="A solar companion for Indian homes" lead="SURYAMITRA AI brings a roof, its panels and a household’s energy use into one place, so decisions rest on numbers you can check.">
        <Prose title="What it is for"><p>Planning a rooftop system, understanding what it could produce, and following how it performs once it is running. It is made for homeowners rather than engineers.</p></Prose>
        <Prose title="What is real and what is not">
          <p>The generation prediction comes from a trained model. Sun positions come from pvlib and live weather from Open-Meteo.</p>
          <p>Panel layouts, energy flows and finances are simulations with their assumptions shown. The roof area and solar health tools are demos until trained models replace them, and they are marked that way wherever they appear.</p>
        </Prose>
        <Prose title="Your data"><p>Buildings, photos and records belong to your account only. For live weather, a rounded location (to about one kilometre) is sent to Open-Meteo. Nothing else leaves the platform.</p></Prose>
      </Page>
    )
  if (page === 'how-it-works')
    return (
      <Page title="From an empty terrace to a working plan" lead="Start with a few measurements. Add more detail when you have it.">
        <ol>
          {STEPS.map(([t, d], i) => (
            <li key={t} className="grid grid-cols-[3.5rem_1fr] border-t border-line py-7"><span className="figure-num text-3xl font-bold text-sun">{i + 1}</span><div><h2 className="text-xl">{t}</h2><p className="mt-1.5 max-w-xl text-muted">{d}</p></div></li>
          ))}
        </ol>
        <Prose title="Using photos">
          <p>Upload clear, overlapping photos of all sides of the building. They are checked for sharpness and coverage first.</p>
          <p>Building a 3D model needs COLMAP or Meshroom, and Blender. If they are not installed on the server, the job stops and tells you, and you can upload a finished GLB file instead. Even good photos do not guarantee accurate dimensions.</p>
        </Prose>
        <LinkButton to="/register">Get started</LinkButton>
      </Page>
    )
  if (page === 'features')
    return (
      <Page title="Everything in one place" lead="Ten tools that share the same building, so you enter your roof only once.">
        <ul className="grid gap-x-12 md:grid-cols-2">
          {FEATURES.map(([t, d, to]) => (
            <li key={t} className="border-t border-line py-6"><Link to={to} className="group block"><h2 className="text-xl group-hover:text-leaf">{t}</h2><p className="mt-1.5 leading-relaxed text-muted">{d}</p></Link></li>
          ))}
        </ul>
      </Page>
    )
  if (page === 'knowledge')
    return (
      <Page title="Solar knowledge" lead="Short answers to the questions homeowners ask first.">
        {ARTICLES.map((a) => (
          <article key={a.id} id={a.id} className="border-t border-line py-9">
            <h2 className="text-2xl">{a.title}</h2>
            <p className="mt-2 text-lg text-forest">{a.summary}</p>
            <div className="mt-4 max-w-2xl space-y-4 leading-relaxed text-muted">{a.body.map((p) => <p key={p}>{p}</p>)}</div>
          </article>
        ))}
      </Page>
    )
  return (
    <Page title="Contact us" lead="Ask a question or report a problem. Include your city if it is about sun or weather data.">
      <div className="max-w-2xl"><ContactForm /></div>
    </Page>
  )
}
