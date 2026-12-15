// Dated pilot. Continent and capital use the existing game record after
// validation. Flag details were checked against the bundled flag artwork.
const reviewed = [
  ['IND','An emblem sits in the middle of my white stripe.','I share borders with both Nepal and Bangladesh.','Agra is home to my white marble Taj Mahal.','New Delhi','Taj_Mahal'],
  ['CHN','My flag has a red field and yellow stars.','I border Mongolia, Laos and Nepal.','My northern hills carry a famous chain of walls and watchtowers.','Beijing','Great_Wall_of_China'],
  ['JPN','My flag uses just two colours.','I am an island country with no land neighbours.','Mount Fuji rises above the island of Honshu.','Tokyo','Mount_Fuji'],
  ['KHM','My flag shows a building with three towers.','My land neighbours are Laos, Thailand and Vietnam.','The temple complex of Angkor Wat is near Siem Reap.','Phnom Penh','Angkor_Wat'],
  ['JOR','A triangle reaches into the stripes of my flag.','I share land borders with Iraq and Saudi Arabia.','In Petra, the ornate Treasury is cut into a cliff.','Amman','Al-Khazneh'],
  ['MMR','My flag has one large white star.','I share a border with both India and Thailand.','The ancient capital of Bagan stands in my Mandalay region.','Naypyidaw','Bagan'],
  ['EGY','My flag has three horizontal bands.','My neighbours include Libya and Sudan.','A giant limestone sphinx watches over Giza.','Cairo','Great_Sphinx_of_Giza'],
  ['MAR','My flag features a single five-pointed star.','I share a long border with Algeria.','The fortified village of Aït Benhaddou was a stop on a caravan route to Marrakesh.','Rabat','A%C3%AFt_Benhaddou'],
  ['MLI','My flag has vertical bands of green, gold and red.','I border both Senegal and Niger.','You can see a vast earthen mosque on the floodplain at Djenné.','Bamako','Great_Mosque_of_Djenn%C3%A9'],
  ['ETH','A blue disc sits at the centre of my striped flag.','My neighbours include Djibouti, Eritrea and Kenya.','Lalibela is famous for its churches cut from solid rock.','Addis Ababa','Church_of_Saint_George,_Lalibela'],
  ['TZA','A black diagonal band crosses my flag.','I border Kenya, Mozambique and Zambia.','Kilimanjaro, the highest peak in Africa, rises here.','Dodoma','Mount_Kilimanjaro'],
  ['GRC','My flag has two colours and a cross.','I share borders with Albania and Turkey.','The Parthenon honours the goddess Athena.','Athens','Parthenon'],
  ['ITA','My flag is a vertical tricolour.','I border both Austria and France.','A huge oval amphitheatre, the Colosseum, stands in my capital.','Rome','Colosseum'],
  ['FRA','My flag has three vertical bands.','I border both Spain and Germany.','My famous iron lattice tower opened in 1889.','Paris','Eiffel_Tower'],
  ['GBR','My flag combines straight and diagonal crosses.','I share a land border with Ireland.','Stonehenge stands on Salisbury Plain.','London','Stonehenge'],
  ['DEU','My flag has three horizontal bands.','Denmark, Poland and Switzerland are among my neighbours.','The fairytale towers of Neuschwanstein rise in Bavaria.','Berlin','Neuschwanstein_Castle'],
  ['ESP','The middle stripe of my flag is twice as wide as the outer stripes.','I share a land border with Portugal.','The palace and fortress of the Alhambra overlook Granada.','Madrid','Alhambra'],
  ['PRT','My flag has a green panel and a larger red panel.','Spain is my only land neighbour.','Belém Tower was once a gateway to my capital.','Lisbon','Bel%C3%A9m_Tower'],
  ['SVN','My flag features a small shield with three stars.','I border Italy, Croatia, Austria and Hungary.','Lake Bled lies in the Julian Alps.','Ljubljana','Lake_Bled'],
  ['CHL','My flag has red, white and blue.','My land neighbours are Peru, Bolivia and Argentina.','Rapa Nui and its huge moai statues are part of me.','Santiago','Ahu_Tongariki'],
  ['USA','My flag has stripes and stars.','I have long land borders with Mexico and Canada.','A copper statue holding a torch stands in New York Harbor.','Washington, D.C.','Statue_of_Liberty'],
  ['CAN','My flag has a white panel between two red ones.','My currency is a dollar.','Lake Louise lies in Banff National Park in Alberta.','Ottawa','Lake_Louise_(Alberta)'],
  ['BRA','A diamond surrounds a blue disc on my flag.','I border both Colombia and Uruguay.','Sugarloaf Mountain rises beside Guanabara Bay in Rio.','Brasília','Sugarloaf_Mountain'],
  ['POL','My flag has just two horizontal bands.','I share borders with Lithuania and Czechia.','Wawel Castle stands beside the Vistula River in Kraków.','Warsaw','Wawel_Castle'],
  ['AUS','My flag shows a pattern of white stars on blue.','A large star sits just below a smaller flag in the corner.','The Great Ocean Road passes the Twelve Apostles rock stacks.','Canberra','The_Twelve_Apostles_(Victoria)'],
  ['NZL','My flag has a blue background and stars.','Four red stars outlined in white form a constellation.','Milford Sound cuts into my South Island.','Wellington','Milford_Sound'],
  ['KEN','My striped flag includes a shield.','I share borders with Uganda and Somalia.','The second-highest mountain in Africa bears my name.','Nairobi','https://whc.unesco.org/en/list/800/'],
  ['ARG','My flag includes a golden sun.','I share borders with Bolivia and Paraguay.','Los Glaciares National Park lies in my part of Patagonia.','Buenos Aires','https://whc.unesco.org/en/list/145/'],
  ['THA','My flag has five horizontal stripes.','My neighbours include Malaysia, Laos and Myanmar.','Wat Arun stands on the Chao Phraya River.','Bangkok','Wat_Arun'],
  ['NOR','My flag has an off-centre cross.','I border both Sweden and Russia.','Geirangerfjord and Nærøyfjord cut deep into my western coast.','Oslo','https://whc.unesco.org/en/list/1195/'],
];

export function detectiveCases(countries) {
  const byIso = new Map(countries.map(c => [c.iso_code,c]));
  const eligible = [];
  for (const [iso,flag,geography,landmark,capital,reference] of reviewed) {
    const country = byIso.get(iso);
    if (!country?.continent || !country.capital.some(c => c.name === capital)) continue;
    const clues = ['My capital is in ' + country.continent + '.',flag,geography,landmark,'My capital is ' + capital + '.'];
    eligible.push({
      target:country.country_id, topic:'Country clues', prompt:landmark, clues, reviewed:'2026-12-15', version:1,
      sources:['https://www.geonames.org/countries/' + country.flag_code.toUpperCase() + '/',
        country.flag_asset, reference.startsWith('https:') ? reference : 'https://en.wikipedia.org/wiki/' + reference],
    });
  }
  // Suppress every conflicting case if a later data change makes a final clue ambiguous.
  return eligible.filter(q => eligible.filter(other => other.clues[4] === q.clues[4]).length === 1);
}
