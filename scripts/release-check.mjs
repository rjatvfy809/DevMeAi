// Fails while the legal pages still have unfilled fields such as [ФИО оператора].
import { readFileSync } from 'node:fs'

const PAGES = ['public/privacy.html', 'public/terms.html']
const FIELD = /\[[^\]\n]*[А-Яа-яЁё][^\]]*\]/g

const unfilled = PAGES.flatMap((page) => {
  const text = readFileSync(new URL(`../${page}`, import.meta.url), 'utf8')
  return [...new Set(text.match(FIELD))].map((field) => `${page}: ${field.replace(/\s+/g, ' ')}`)
})

if (unfilled.length) {
  console.error(`Заполните перед релизом:\n${unfilled.join('\n')}`)
  process.exit(1)
}
console.log('Поля в документах заполнены.')
