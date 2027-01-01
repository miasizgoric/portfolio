// The address is stored backwards and turned round only when the link is used, so a harvester matching addresses in the markup or the bundle finds none.
const MAIL_REVERSED = 'moc.liamg@gim.cirogzisaim'

// Where to reach me, in the order shown; the page only ever shows the label, never the address behind it.
const CONTACT: { label: string; href?: string }[] = [
  { label: 'mail' },
  { label: 'linkedin', href: 'https://www.linkedin.com/in/miasizgoric' },
  { label: 'github', href: 'https://github.com/miasizgoric' },
]

const LINK_CLASS =
  'cursor-pointer text-white/55 outline-none transition-colors hover:text-white focus-visible:text-white focus-visible:underline focus-visible:underline-offset-4'

function writeMail() {
  window.open(`mailto:${[...MAIL_REVERSED].reverse().join('')}`, '_blank', 'noopener')
}

export function ContactFooter() {
  return (
    <footer className="mx-auto mt-auto flex w-full max-w-[18rem] flex-col items-center gap-4 border-t border-white/10 pt-8 font-mono text-[11px] lowercase tracking-[0.3em] sm:max-w-lg">
      <span className="text-white/30">contact</span>
      <ul className="flex flex-wrap justify-center gap-x-8 gap-y-3">
        {CONTACT.map(({ label, href }) => (
          <li key={label}>
            {href ? (
              <a href={href} target="_blank" rel="noopener noreferrer" className={LINK_CLASS}>
                {label}
              </a>
            ) : (
              <button type="button" onClick={writeMail} className={LINK_CLASS}>
                {label}
              </button>
            )}
          </li>
        ))}
      </ul>
    </footer>
  )
}
