export const STEPS = [
  ['Describe your building', 'Add its location, roof size and the direction it faces. Photos are optional.'],
  ['Shape the layout', 'Place panels on a 3D version of the roof and watch the sun move across them.'],
  ['Check the numbers', 'Compare simulated output, run the billing-based model and test the finances.'],
  ['Keep track', 'Record use, battery and grid units, then see what to change.'],
] as const

export const FEATURES = [
  ['3D solar twin', 'A model of your building with real sun positions, shadows, weather scenarios and energy flow.', '/app/studio'],
  ['Panel optimisation', 'Row spacing, obstructions, tilt and direction, compared side by side.', '/app/optimisation'],
  ['Generation prediction', 'A trained CatBoost model that reads billing and meter details and returns kWh.', '/app/prediction'],
  ['Weather and sun', 'Live conditions from Open-Meteo and sun positions from pvlib.', '/app/weather'],
  ['Household energy', 'Appliances and daily use, with your biggest loads first.', '/app/household'],
  ['Battery and grid', 'An hour-by-hour simulation next to the units you actually record.', '/app/battery-grid'],
  ['Solar health', 'Expected against actual generation, with things to check. This one is a demo for now.', '/app/health'],
  ['Recommendations', 'Suggestions from clear rules, each showing the records behind it.', '/app/recommendations'],
  ['Financial analysis', 'Payback, running total and return, with every assumption editable.', '/app/finance'],
  ['Reports', 'A summary for any period, ready to download as CSV.', '/app/reports'],
] as const

export const FAQ = [
  ['Do I need solar panels already?', 'No. You can plan a roof first and start recording energy use later.'],
  ['Is the 3D house an exact copy of mine?', 'No. It is an illustration drawn from the dimensions you enter. If you have a surveyed GLB model, you can upload it and view that instead.'],
  ['Can you build a 3D model from my photos?', 'Only when the server has reconstruction software installed. If it does not, the job says so and you can upload a model made elsewhere.'],
  ['How accurate is the generation prediction?', 'In historical validation the model was off by 11.9 kWh on average. A new prediction can be better or worse than that.'],
  ['Who can see my data?', 'Only your account. Photos and models are stored privately and are never given a public link.'],
] as const

export const ARTICLES = [
  {
    id: 'direction', title: 'Which way should panels face in India?', summary: 'South is best, but east and west lose less than many people expect.',
    body: [
      'India lies north of the equator, so the midday sun is in the southern sky for most of the year. Panels that face south collect the most over twelve months.',
      'East and west are still useful. An east-facing roof makes more in the morning and a west-facing roof makes more in the late afternoon, which can suit homes with evening loads. The optimisation page compares each direction for your location.',
    ],
  },
  {
    id: 'tilt', title: 'How much should panels tilt?', summary: 'Close to your latitude for the year as a whole, and often a little less on a terrace.',
    body: [
      'A tilt near your latitude is a good starting point: about 13° in Bengaluru and 28° in Delhi.',
      'On a small terrace, a lower tilt can be the better choice. Low rows cast shorter shadows, so they can stand closer together and more of them fit. Keep some tilt so that rain can wash off dust.',
    ],
  },
  {
    id: 'kw-kwh', title: 'What is the difference between kW and kWh?', summary: 'One is speed, the other is distance.',
    body: [
      'A kilowatt (kW) says how fast energy is made or used at one moment. A kilowatt-hour (kWh) is the total over time, and it is the “unit” on your electricity bill.',
      'A 3 kW system does not produce 3 kW all day. Output rises with the sun, peaks around noon and falls again, and the area under that curve is the day’s kWh.',
    ],
  },
  {
    id: 'net-metering', title: 'What does net metering do?', summary: 'It credits the power you send to the grid. The rules depend on your state.',
    body: [
      'When your panels make more than the house needs, the surplus flows to the grid and a two-way meter records it. Under net metering those units are set against the units you import.',
      'Some states and system sizes use net billing instead, where exported units earn a fixed rate that is lower than the retail tariff. Check the current rules with your DISCOM and enter the right export credit in the financial analysis.',
    ],
  },
  {
    id: 'dust', title: 'How do dust and shade affect output?', summary: 'A thin film matters, and a small shadow can matter more.',
    body: [
      'Dust blocks light before it reaches the cells. The loss depends on your area and on how long it has been since rain. Clean panels early in the morning with plain water and a soft brush, never when the glass is hot.',
      'Shade from a water tank or a new building next door can cut output by more than the shaded area suggests, because cells are wired in series. If generation drops, look for new shade first.',
    ],
  },
]
