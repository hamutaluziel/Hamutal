// Every place and camera. Order follows the valleys; the tour order is in TOUR.
export const PLACES = [
  ['ortisei', 'Ortisei', 'Val Gardena', 'village', 1236, 46.5763, 11.6715],
  ['resciesa', 'Resciesa', 'Val Gardena', 'lift', 2132, 46.5880, 11.6740],
  ['cristina', 'Santa Cristina', 'Val Gardena', 'village', 1428, 46.5597, 11.7177],
  ['colraiser', 'Col Raiser', 'Val Gardena', 'lift', 2106, 46.5848, 11.7453],
  ['montepana', 'Monte Pana', 'Val Gardena', 'village', 1636, 46.5518, 11.7155],
  ['selva', 'Selva', 'Val Gardena', 'village', 1563, 46.5574, 11.7605],
  ['plandegralba', 'Plan de Gralba', 'Val Gardena', 'lift', 1800, 46.5337, 11.7720],
  ['dantercepies', 'Dantercepies', 'Val Gardena', 'lift', 2298, 46.5537, 11.7998],
  ['saslong', 'Ciampinoi', 'Val Gardena', 'lift', 2249, 46.5386, 11.7534],
  ['pizsella', 'Piz Sella', 'Val Gardena', 'lift', 2284, 46.5320, 11.7511],
  ['seceda', 'Seceda', 'Seceda and Alpe di Siusi', 'lift', 2500, 46.5979, 11.7243],
  ['alpedisiusi', 'Alpe di Siusi', 'Seceda and Alpe di Siusi', 'village', 1844, 46.5440, 11.6330],
  ['passosella', 'Passo Sella', 'The passes', 'pass', 2218, 46.5086, 11.7628],
  ['passogardena', 'Passo Gardena', 'The passes', 'pass', 2121, 46.5508, 11.8083],
  ['pordoi', 'Passo Pordoi', 'The passes', 'pass', 2239, 46.4878, 11.8140],
  ['campolongo', 'Passo Campolongo', 'The passes', 'pass', 1875, 46.5200, 11.8742],
  ['campitello', 'Campitello', 'Val di Fassa', 'village', 1448, 46.4766, 11.7407],
  ['colrodella', 'Col Rodella', 'Val di Fassa', 'lift', 2395, 46.4959, 11.7513],
  ['canazei', 'Canazei', 'Val di Fassa', 'village', 1460, 46.4769, 11.7709],
  ['belvedere', 'Belvedere', 'Val di Fassa', 'lift', 2382, 46.4810, 11.7930],
  ['corvara', 'Corvara', 'Alta Badia', 'village', 1568, 46.5503, 11.8734],
  ['colfosco', 'Colfosco', 'Alta Badia', 'village', 1645, 46.5520, 11.8480],
  ['lavilla', 'La Villa', 'Alta Badia', 'village', 1433, 46.5838, 11.8994],
  ['sancassiano', 'San Cassiano', 'Alta Badia', 'village', 1537, 46.5701, 11.9361],
  ['badia', 'Badia', 'Alta Badia', 'village', 1324, 46.6158, 11.8937],
  ['boe', 'Boè', 'Alta Badia', 'lift', 2198, 46.5266, 11.8627],
  ['arabba', 'Arabba', 'Arabba', 'village', 1602, 46.4989, 11.8748],
  ['portavescovo', 'Porta Vescovo', 'Arabba', 'lift', 2478, 46.4731, 11.8671],
].map(([id, name, valley, kind, elev, lat, lon]) => ({ id, name, valley, kind, elev, lat, lon, high: elev >= 2000 }));

export const placeById = Object.fromEntries(PLACES.map((p) => [p.id, p]));
export const VALLEYS = [...new Set(PLACES.map((p) => p.valley))];

// The ski tour around the Sella group, clockwise.
export const TOUR = ['selva', 'dantercepies', 'passogardena', 'colfosco', 'corvara', 'boe', 'campolongo', 'arabba', 'portavescovo', 'pordoi', 'belvedere', 'canazei', 'campitello', 'colrodella', 'passosella', 'plandegralba', 'saslong'];

const VG = 'https://www.valgardena.it/en/webcams/';
const AB = 'https://www.altabadia.org/en/alta-badia-webcam';
const AR = 'https://www.arabba.it/it/webcam-arabba-fodom/43-0.html';
const FA = 'https://www.fassa.com/en/webcam';

// kind: 'round' is a 360 degree Panomax camera that keeps every frame of the day,
// 'wide' is a panorama with two ends, 'flat' is an ordinary picture.
// look: where the best view sits in the picture, from 0 to 1.
const round = (id, place, title, pano, page, look = 0.5) => ({ id, place, title, kind: 'round', pano, page, look });
const wide = (id, place, title, src, page, look = 0.5) => ({ id, place, title, kind: 'wide', src, page, look });
const flat = (id, place, title, src, page) => ({ id, place, title, kind: 'flat', src, page, look: 0.5 });
const fer = (n) => `https://wtvpict.feratel.com/picture/${n}.jpeg`;

export const CAMS = [
  round('rodella', 'colrodella', 'Col Rodella', 1395, 'https://colrodella.panomax.com', 0.33),
  flat('sassolungo', 'passosella', 'Passo Sella, Sassolungo', 'https://api.scenaridigitali.com/media/sassolungo/image.jpg', VG + 'passo-sella-webcam/'),
  round('pizsella360', 'pizsella', 'Piz Sella', 12030, VG + 'piz-sella-panocam/'),
  round('gralba360', 'plandegralba', 'Plan de Gralba', 12122, VG + 'plan-de-gralba-panocam/'),
  round('ciampinoi360', 'saslong', 'Ciampinoi', 1219, VG + 'ciampinoi-panocam/'),
  // Selva, Tubla (wolkenstein.it-wms.com) is left out: its picture stopped updating in December 2026.
  round('danter360', 'dantercepies', 'Dantercepies', 1186, VG + 'dantercepies-panocam/'),
  flat('janin', 'colfosco', 'Colfosco, Janin', fer('35/6329'), AB),
  flat('arlara', 'corvara', 'Corvara, Piz Arlara', fer('37/6320'), AB),
  flat('boe', 'boe', 'Boè, top station', fer('35/6321'), AB),
  flat('becderoces', 'arabba', 'Arabba, Bec de Roces', fer('35/6371'), AR),
  flat('burz', 'arabba', 'Arabba, Monte Burz', fer('35/6372'), AR),
  flat('padon', 'arabba', 'Arabba, Passo Padon', fer('35/6374'), AR),
  round('vescovo360', 'portavescovo', 'Porta Vescovo', 1065, 'https://portavescovo.panomax.com'),
  round('rossi360', 'belvedere', 'Belvedere, Col dei Rossi', 1343, FA + '/canazei-belvedere-col-rodella-passo-pordoi/webcam-canazei-belvedere-col-dei-rossi-1', 0.68),
  round('bece360', 'pordoi', 'Passo Pordoi, Sass Becè', 1293, FA + '/canazei-belvedere-col-rodella-passo-pordoi/webcam-canazei-passo-pordoi-sass-bece-refuge', 0.42),
  flat('pordoi', 'pordoi', 'Passo Pordoi', fer('35/6416'), FA),
  round('seceda360', 'seceda', 'Seceda', 1044, VG + 'seceda-panocam/', 0.77),
  flat('seceda', 'seceda', 'Seceda, the Odle peaks', fer('37/6344'), VG + 'seceda-live/'),
  round('raiser360', 'colraiser', 'Col Raiser', 1226, VG + 'col-raiser-panocam/'),
  flat('raiser', 'colraiser', 'Col Raiser, close up', fer('37/6345'), VG + 'col-raiser-live/'),
  flat('resciesa', 'resciesa', 'Resciesa', fer('37/6343'), VG + 'resciesa-live/'),
  flat('danter', 'dantercepies', 'Dantercepies, close up', fer('37/6340'), VG + 'dantercepies-live/'),
  flat('ciampinoi', 'saslong', 'Ciampinoi, close up', fer('37/6341'), VG + 'ciampinoi-live/'),
  flat('pizsella', 'pizsella', 'Piz Sella, close up', fer('37/6342'), VG + 'piz-sella-live/'),
  flat('pana', 'montepana', 'Monte Pana', fer('37/6347'), VG + 'monte-pana-live/'),
  wide('pana360', 'montepana', 'Monte Pana, wide', 'https://monte-pana.panocloud.webcam/panorama1.jpg', VG + 's-cristina-monte-pana-panocam/'),
  flat('cristina', 'cristina', 'Santa Cristina, the Saslong slope', 'https://www.foto-webcam.eu/webcam/st-christina/current/1200.jpg', 'https://www.foto-webcam.eu/webcam/st-christina/'),
  wide('cristina360', 'cristina', 'Santa Cristina, wide', 'https://s-cristina.it-wms.com/panorama1.jpg', VG + 's-cristina-panocam/'),
  wide('ortisei', 'ortisei', 'Ortisei, Solaria', 'https://st-ulrich.it-wms.com/panorama1.jpg', VG + 'ortisei-solaria-panocam/'),
  wide('ortisei2', 'ortisei', 'Ortisei, San Giacomo', 'https://jakoberhof.it-wms.com/panorama1.jpg', VG + 'ortisei-s-giacomo-panocam/'),
  round('siusi360', 'alpedisiusi', 'Alpe di Siusi, Compaccio', 1389, 'https://seiseralm.panomax.com/'),
  round('bullaccia', 'alpedisiusi', 'Alpe di Siusi, Bullaccia', 7296, VG + 'seiser-alm-bullaccia-panocam/'),
  wide('siusi', 'alpedisiusi', 'Alpe di Siusi, wide', 'https://stulrich-seiseralm.it-wms.com/panorama1.jpg', VG + 'seiser-alm-panocam/'),
  flat('laila', 'lavilla', 'La Villa, Piz La Ila', fer('35/6323'), AB),
  flat('sorega', 'sancassiano', 'San Cassiano, Piz Sorega', fer('35/6324'), AB),
  flat('gardena', 'colfosco', 'Colfosco, towards the Gardena Pass', fer('35/6322'), AB),
  flat('lacrusc', 'badia', 'Badia, La Crusc', fer('35/6326'), AB),
];
export const camById = Object.fromEntries(CAMS.map((c) => [c.id, c]));

// Places with no camera that may be shown here borrow the nearest one: [camera, where to look].
export const NEAR = {
  campitello: [['rodella', 0.33], ['rossi360', 0.47]],
  canazei: [['rossi360', 0.47]],
  selva: [['ciampinoi360', 0.5], ['danter360', 0.5]],
  passogardena: [['danter360', 0.5]],
  campolongo: [['boe', 0.5]],
};
// The place's own camera, where it can be watched only on another site.
export const OWN_SITE = {
  campitello: 'https://www.skylinewebcams.com/en/webcam/italia/trentino-alto-adige/trento/campitello-di-fassa.html',
  campolongo: 'https://www.skylinewebcams.com/en/webcam/italia/veneto/belluno/passo-campolongo.html',
  passogardena: 'https://www.ras.bz.it/it/webcam/detail/passo-gardena/',
};

// Cameras that can only be watched on their own site.
export const ELSEWHERE = [
  ['Passo Gardena', 'https://www.ras.bz.it/it/webcam/detail/passo-gardena/'],
  ['Campitello and Col Rodella', FA + '/canazei-belvedere-col-rodella-passo-pordoi/webcam-campitello-col-rodella'],
  ['Canazei and Belvedere', FA + '/canazei-belvedere-col-rodella-passo-pordoi/webcam-canazei-belvedere-col-dei-rossi'],
  ['Arabba and Passo Campolongo', AR],
];
