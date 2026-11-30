import * as cheerio from 'cheerio'

export const flattenMentions = ($: cheerio.CheerioAPI) => {
  $('span[data-type="mention"]').each((_, span) => {
    const $mention = $(span)
    const email = $mention.attr('data-id')
    if (!email) return

    $mention.replaceWith(
      $('<a></a>')
        .attr('href', `mailto:${email}`)
        .text($mention.text() || `@${$mention.attr('data-label') || email}`),
    )
  })
}
