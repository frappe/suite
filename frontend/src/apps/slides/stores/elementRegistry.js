const elementDivs = new Map()

const registerElementDiv = (id, el) => {
  if (el) elementDivs.set(id, el)
  else elementDivs.delete(id)
}

const getElementDiv = (id) => elementDivs.get(id) || null

export { registerElementDiv, getElementDiv }
