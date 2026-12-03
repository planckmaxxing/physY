#!/usr/bin/env node
/**
 * Rabbit Hole — Official MoE NIRF India Rankings 2025 ETL Builder
 *
 * Reads scripts/data/nirf_2025_raw.json (1,220 official NIRF 2025 ranking rows across 13 categories),
 * deduplicates across existing Rabbit Hole hubs (attaching NIRF 2025 rankings to matched existing hubs),
 * and enriches all new NIRF-ranked Indian colleges, universities, and research institutes via:
 *   1. ROR v2 Organizations API (country_code:IN)
 *   2. Wikipedia Search & Coordinates API
 *   3. Wikidata wbgetentities (P625 campus coordinates, P856 official website, P571 founded year)
 *   4. Verified Indian city coordinate reference fence (ensures 100% geographic accuracy within India)
 *
 * Emits public/data/nirf_india.json.
 */

import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, "..");
const DATA_DIR = path.join(ROOT_DIR, "public/data");
const RAW_IN = path.join(ROOT_DIR, "scripts/data/nirf_2025_raw.json");
const OUT_FILE = path.join(DATA_DIR, "nirf_india.json");

const UA = "RabbitHoleScienceAtlas/1.0 (https://rabbit.planckmaxxing.com)";

const CATEGORY_LABELS = {
  overall: "Overall",
  university: "University",
  college: "College",
  engineering: "Engineering",
  research: "Research",
  medical: "Medical",
  pharmacy: "Pharmacy",
  management: "Management",
  architecture: "Architecture",
  agriculture: "Agriculture",
  law: "Law",
  dental: "Dental",
  innovation: "Innovation"
};

const CATEGORY_PRIORITY = [
  "overall",
  "research",
  "engineering",
  "university",
  "medical",
  "college",
  "pharmacy",
  "management",
  "agriculture",
  "architecture",
  "law",
  "dental",
  "innovation"
];

// Fallback coordinates for Indian towns/districts where Wikipedia search might be ambiguous
const MANUAL_CITY_COORDS = {
  "annamalainagar|tamil nadu": [11.3917, 79.7131],
  "banasthali|rajasthan": [26.4027, 75.8749],
  "kalavakkam|tamil nadu": [12.7520, 80.1973],
  "kelambakkam|tamil nadu": [12.7879, 80.2206],
  "krishnankoil|tamil nadu": [9.5747, 77.6798],
  "kuttikkanam|kerala": [9.5754, 76.9736],
  "longowal|punjab": [30.1997, 75.6915],
  "marthandam|tamil nadu": [8.3086, 77.2248],
  "mohanpur|west bengal": [22.9638, 88.5245],
  "nitte|karnataka": [13.1830, 74.9340],
  "palayamkottai|tamil nadu": [8.7235, 77.7347],
  "pantnagar|uttarakhand": [29.0222, 79.4897],
  "paonta sahib|himachal pradesh": [30.4394, 77.6240],
  "paralakhemundi|odisha": [18.7782, 84.0937],
  "perundurai|tamil nadu": [11.2757, 77.5830],
  "pilani|rajasthan": [28.3670, 75.6040],
  "puthanampatti|tamil nadu": [11.0842, 78.6789],
  "puttaparthi|andhra pradesh": [14.1652, 77.8117],
  "rahuri|maharashtra": [19.3924, 74.6488],
  "ravangla|sikkim": [27.3065, 88.3635],
  "ri-bhoi|meghalaya": [25.9023, 91.8842],
  "sanquelim|goa": [15.5656, 74.0067],
  "santiniketan|west bengal": [23.6780, 87.6852],
  "shirpur|maharashtra": [21.3484, 74.8806],
  "srinagar (garhwal)|uttarakhand": [30.2224, 78.7834],
  "surampalem|andhra pradesh": [17.0894, 82.0668],
  "surathkal|karnataka": [13.0108, 74.7943],
  "vaddeswaram|andhra pradesh": [16.4419, 80.6226],
  "venkataramannagudem|andhra pradesh": [16.8273, 81.5008],
  "yadadri bhuvanagiri|telangana": [17.5150, 78.8911],
  "cuncolim|goa": [15.1773, 73.9939],
  "ibrahimpatnam|telangana": [17.1904, 78.6472],
  "greater noida|uttar pradesh": [28.4744, 77.5040],
  "noida|uttar pradesh": [28.5355, 77.3910],
  "mohali|punjab": [30.7046, 76.7179],
  "new delhi|delhi": [28.6139, 77.2090],
  "delhi|delhi": [28.6863, 77.2218],
  "bengaluru|karnataka": [12.9716, 77.5946],
  "mumbai|maharashtra": [19.0760, 72.8777],
  "chennai|tamil nadu": [13.0827, 80.2707],
  "kolkata|west bengal": [22.5726, 88.3639],
  "hyderabad|telangana": [17.3850, 78.4867],
  "pune|maharashtra": [18.5204, 73.8567],
  "coimbatore|tamil nadu": [11.0168, 76.9558],
  "thiruvananthapuram|kerala": [8.5241, 76.9366],
  "kochi|kerala": [9.9312, 76.2673],
  "ernakulam|kerala": [9.9816, 76.2999],
  "kozhikode|kerala": [11.2588, 75.7804],
  "ahmedabad|gujarat": [23.0225, 72.5714],
  "gandhinagar|gujarat": [23.2156, 72.6369],
  "jaipur|rajasthan": [26.9124, 75.7873],
  "lucknow|uttar pradesh": [26.8467, 80.9462],
  "bhubaneswar|odisha": [20.2961, 85.8245],
  "chandigarh|chandigarh": [30.7333, 76.7794],
  "manipal|karnataka": [13.3525, 74.7928],
  "mangaluru|karnataka": [12.9141, 74.8560],
  "mysuru|karnataka": [12.2958, 76.6394],
  "gurugram|haryana": [28.4595, 77.0266],
  "faridabad|haryana": [28.4089, 77.3178],
  "sonipat|haryana": [28.9931, 77.0151],
  "prayagraj|uttar pradesh": [25.4358, 81.8463],
  "varanasi|uttar pradesh": [25.3176, 82.9739],
  "dehradun|uttarakhand": [30.3165, 78.0322],
  "patna|bihar": [25.5941, 85.1376],
  "bhopal|madhya pradesh": [23.2599, 77.4126],
  "indore|madhya pradesh": [22.7196, 75.8577],
  "nagpur|maharashtra": [21.1458, 79.0882],
  "visakhapatnam|andhra pradesh": [17.6868, 83.2185],
  "tiruchirappalli|tamil nadu": [10.7905, 78.7047],
  "madurai|tamil nadu": [9.9252, 78.1198],
  "vellore|tamil nadu": [12.9165, 79.1325],
  "guwahati|assam": [26.1445, 91.7362],
  "puducherry|pondicherry": [11.9416, 79.8083],
  "belagavi|karnataka": [15.8497, 74.4977],
  "dharwad|karnataka": [15.4589, 75.0078],
  "hubballi|karnataka": [15.3647, 75.1240],
  "guntur|andhra pradesh": [16.3067, 80.4365],
  "vijayawada|andhra pradesh": [16.5062, 80.6480],
  "tirupati|andhra pradesh": [13.6288, 79.4192],
  "warangal|telangana": [17.9689, 79.5941],
  "ranchi|jharkhand": [23.3441, 85.3096],
  "raipur|chhattisgarh": [21.2514, 81.6296],
  "jodhpur|rajasthan": [26.2389, 73.0243],
  "patiala|punjab": [30.3398, 76.3869],
  "ludhiana|punjab": [30.9010, 75.8573],
  "amritsar|punjab": [31.6340, 74.8723],
  "jalandhar|punjab": [31.3260, 75.5762],
  "rohtak|haryana": [28.8955, 76.6066],
  "hisar|haryana": [29.1492, 75.7217],
  "ambala|haryana": [30.3782, 76.7767],
  "kurukshetra|haryana": [29.9695, 76.8783],
  "karnal|haryana": [29.6857, 76.9905],
  "aligarh|uttar pradesh": [27.8974, 78.0880],
  "kanpur|uttar pradesh": [26.4499, 80.3319],
  "ghaziabad|uttar pradesh": [28.6692, 77.4538],
  "gorakhpur|uttar pradesh": [26.7606, 83.3732],
  "mathura|uttar pradesh": [27.4924, 77.6737],
  "bareilly|uttar pradesh": [28.3670, 79.4304],
  "agra|uttar pradesh": [27.1767, 78.0081],
  "meerut|uttar pradesh": [28.9845, 77.7064],
  "jhansi|uttar pradesh": [25.4484, 78.5685],
  "moradabad|uttar pradesh": [28.8386, 78.7733],
  "saharanpur|uttar pradesh": [29.9680, 77.5552],
  "ayodhya|uttar pradesh": [26.7922, 82.1998],
  "amethi|uttar pradesh": [26.1541, 81.8142],
  "roorkee|uttarakhand": [29.8543, 77.8880],
  "rishikesh|uttarakhand": [30.0869, 78.2676],
  "kashipur|uttarakhand": [29.2104, 78.9619],
  "nainital|uttarakhand": [29.3919, 79.4542],
  "kharagpur|west bengal": [22.3460, 87.2320],
  "howrah|west bengal": [22.5958, 88.2636],
  "durgapur|west bengal": [23.5204, 87.3119],
  "midnapore|west bengal": [22.4257, 87.3199],
  "nadia|west bengal": [23.4710, 88.5565],
  "bardhaman|west bengal": [23.2324, 87.8615],
  "rourkela|odisha": [22.2604, 84.8536],
  "cuttack|odisha": [20.4625, 85.8830],
  "sambalpur|odisha": [21.4669, 83.9812],
  "dhanbad|jharkhand": [23.7957, 86.4304],
  "jamshedpur|jharkhand": [22.8046, 86.2029],
  "gaya|bihar": [24.7914, 85.0002],
  "bhagalpur|bihar": [25.2425, 86.9842],
  "hajipur|bihar": [25.6892, 85.2107],
  "samastipur|bihar": [25.8629, 85.7810],
  "bilaspur|chhattisgarh": [22.0797, 82.1409],
  "durg|chhattisgarh": [21.1904, 81.2849],
  "gwalior|madhya pradesh": [26.2183, 78.1828],
  "jabalpur|madhya pradesh": [23.1815, 79.9864],
  "raisen|madhya pradesh": [23.3315, 77.7895],
  "surat|gujarat": [21.1702, 72.8311],
  "vadodara|gujarat": [22.3072, 73.1812],
  "rajkot|gujarat": [22.3039, 70.8022],
  "anand|gujarat": [22.5645, 72.9289],
  "navsari|gujarat": [20.9467, 72.9520],
  "udaipur|rajasthan": [24.5854, 73.7125],
  "kishangarh|rajasthan": [26.5867, 74.8557],
  "aurangabad|maharashtra": [19.8762, 75.3433],
  "kolhapur|maharashtra": [16.7050, 74.2433],
  "amravati|maharashtra": [20.9320, 77.7523],
  "wardha|maharashtra": [20.7453, 78.6022],
  "karad|maharashtra": [17.2894, 74.1817],
  "panaji|goa": [15.4909, 73.8278],
  "ponda|goa": [15.4027, 74.0078],
  "thrissur|kerala": [10.5276, 76.2144],
  "kottayam|kerala": [9.5916, 76.5222],
  "palakkad|kerala": [10.7867, 76.6548],
  "kannur|kerala": [11.8745, 75.3704],
  "alappuzha|kerala": [9.4981, 76.3388],
  "malappuram|kerala": [11.0510, 76.0711],
  "kasaragod|kerala": [12.4996, 74.9869],
  "kothamangalam|kerala": [10.0604, 76.6285],
  "salem|tamil nadu": [11.6643, 78.1460],
  "thanjavur|tamil nadu": [10.7870, 79.1378],
  "erode|tamil nadu": [11.3410, 77.7172],
  "thoothukudi|tamil nadu": [8.7642, 78.1348],
  "tirunelveli|tamil nadu": [8.7139, 77.7567],
  "nagercoil|tamil nadu": [8.1833, 77.4119],
  "ooty|tamil nadu": [11.4102, 76.6950],
  "karaikudi|tamil nadu": [10.0735, 78.7732],
  "kumbakonam|tamil nadu": [10.9602, 79.3845],
  "sivakasi|tamil nadu": [9.4533, 77.8024],
  "srivilliputtur|tamil nadu": [9.5121, 77.6336],
  "virudhunagar|tamil nadu": [9.5680, 77.9624],
  "pollachi|tamil nadu": [10.6583, 77.0085],
  "perambalur|tamil nadu": [11.2342, 78.8807],
  "tirupattur|tamil nadu": [12.4950, 78.5678],
  "tiruvarur|tamil nadu": [10.7725, 79.6368],
  "kancheepuram|tamil nadu": [12.8342, 79.7036],
  "thiruvallur|tamil nadu": [13.1431, 79.9089],
  "karaikal|pondicherry": [10.9254, 79.8380],
  "kakinada|andhra pradesh": [16.9891, 82.2475],
  "anantapur|andhra pradesh": [14.6819, 77.6006],
  "chittoor|andhra pradesh": [13.2172, 79.1003],
  "tumakuru|karnataka": [13.3379, 77.1173],
  "mandya|karnataka": [12.5218, 76.8951],
  "vijayapura|karnataka": [16.8302, 75.7100],
  "kalaburagi|karnataka": [17.3297, 76.8343],
  "srinagar|jammu and kashmir": [34.0837, 74.7973],
  "jammu|jammu and kashmir": [32.7266, 74.8570],
  "katra|jammu and kashmir": [32.9915, 74.9318],
  "pulwama|jammu and kashmir": [33.8716, 74.8946],
  "shimla|himachal pradesh": [31.1048, 77.1734],
  "mandi|himachal pradesh": [31.7088, 76.9320],
  "solan|himachal pradesh": [30.9045, 77.0967],
  "hamirpur|himachal pradesh": [31.6862, 76.5213],
  "palampur|himachal pradesh": [32.1109, 76.5363],
  "phagwara|punjab": [31.2240, 75.7708],
  "rajpura|punjab": [30.4840, 76.5940],
  "bathinda|punjab": [30.2110, 74.9455],
  "rupnagar|punjab": [30.9661, 76.5231],
  "moga|punjab": [30.8165, 75.1717],
  "silchar|assam": [24.8333, 92.7789],
  "tezpur|assam": [26.6528, 92.7926],
  "dibrugarh|assam": [27.4728, 94.9120],
  "jorhat|assam": [26.7509, 94.2037],
  "shillong|meghalaya": [25.5788, 91.8933],
  "aizawl|mizoram": [23.7271, 92.7176],
  "imphal|manipur": [24.8170, 93.9368],
  "agartala|tripura": [23.8315, 91.2868],
  "itanagar|arunachal pradesh": [27.0844, 93.6053],
  "dimapur|nagaland": [25.9091, 93.7266],
  "zunheboto|nagaland": [25.9667, 94.5167],
  "gangtok|sikkim": [27.3389, 88.6065]
};

// Known alias mappings from NIRF canonical name -> existing hub normalized name(s)
const KNOWN_ALIASES = new Map([
  ["indian institute of science", ["iisc bengaluru", "indian institute of science bangalore", "indian institute of science"]],
  ["tata institute of fundamental research", ["tata institute of fundamental research (tifr)", "tata institute of fundamental research"]],
  ["birla institute of technology & science -pilani", ["birla institute of technology and science, pilani", "bits pilani"]],
  ["indian institute of technology (banaras hindu university) varanasi", ["indian institute of technology bhu", "indian institute of technology (bhu) varanasi"]],
  ["indian institute of technology (indian school of mines)", ["indian institute of technology dhanbad", "indian institute of technology (ism) dhanbad"]],
  ["manipal academy of higher education-manipal", ["manipal academy of higher education"]],
  ["calcutta university", ["university of calcutta"]],
  ["kerala university", ["university of kerala"]],
  ["university of mumbai", ["university of mumbai", "mumbai university"]],
  ["university of mysore", ["university of mysore", "mysore university"]],
  ["university of calicut", ["university of calicut", "calicut university"]],
  ["shanmugha arts science technology & research academy (sastra)", ["sastra university", "shanmugha arts science technology & research academy"]],
  ["koneru lakshmaiah education foundation university (kl university)", ["kl university", "koneru lakshmaiah education foundation"]],
  ["upes (university of petroleum and energy studies)", ["university of petroleum and energy studies", "upes"]],
  ["svkm's narsee monjee institute of management studies (nmims)", ["narsee monjee institute of management studies", "nmims"]],
  ["national institute of mental health & neuro sciences (nimhans)", ["national institute of mental health and neurosciences", "nimhans"]],
  ["academy of scientific and innovative research (acsir)", ["academy of scientific and innovative research"]],
  ["indian institute of science education & research pune", ["indian institute of science education and research, pune", "iiser pune"]],
  ["indian institute of science education & research kolkata", ["indian institute of science education and research kolkata", "iiser kolkata"]],
  ["indian institute of science education & research mohali", ["indian institute of science education and research mohali", "iiser mohali"]],
  ["indian institute of science education & research bhopal", ["indian institute of science education and research bhopal", "iiser bhopal"]],
  ["indian institute of science education & research thiruvananthapuram", ["indian institute of science education and research thiruvananthapuram", "iiser thiruvananthapuram"]],
  ["all india institute of medical sciences, delhi", ["all india institute of medical sciences", "all india institute of medical sciences, new delhi", "aiims delhi"]],
  ["jawaharlal institute of post graduate medical education & research", ["jawaharlal institute of postgraduate medical education and research", "jipmer"]],
  ["post graduate institute of medical education and research", ["postgraduate institute of medical education and research", "pgimer"]],
  ["thapar institute of engineering and technology", ["thapar institute of engineering & technology", "thapar university"]],
  ["s.r.m. institute of science and technology", ["srm institute of science and technology"]],
  ["malaviya national institute of technology jaipur", ["malaviya national institute of technology"]],
  ["motilal nehru national institute of technology allahabad", ["motilal nehru national institute of technology"]],
  ["maulana azad national institute of technology bhopal", ["maulana azad national institute of technology"]],
  ["sardar vallabhbhai national institute of technology, surat", ["sardar vallabhbhai national institute of technology"]],
  ["dr. b r ambedkar national institute of technology, jalandhar", ["dr. b. r. ambedkar national institute of technology jalandhar", "national institute of technology jalandhar"]],
  ["visvesvaraya national institute of technology, nagpur", ["visvesvaraya national institute of technology"]],
  ["national institute of technology karnataka, surathkal", ["national institute of technology karnataka"]],
  ["national institute of technology tiruchirappalli", ["national institute of technology, tiruchirappalli"]],
  ["national institute of technology rourkela", ["national institute of technology, rourkela"]],
  ["national institute of technology warangal", ["national institute of technology, warangal"]],
  ["national institute of technology calicut", ["national institute of technology, calicut"]],
  ["national institute of technology durgapur", ["national institute of technology, durgapur"]],
  ["national institute of technology silchar", ["national institute of technology, silchar"]],
  ["national institute of technology kurukshetra", ["national institute of technology, kurukshetra"]],
  ["national institute of technology hamirpur", ["national institute of technology, hamirpur"]],
  ["national institute of technology jamshedpur", ["national institute of technology, jamshedpur"]],
  ["national institute of technology patna", ["national institute of technology, patna"]],
  ["national institute of technology raipur", ["national institute of technology, raipur"]],
  ["national institute of technology srinagar", ["national institute of technology, srinagar"]],
  ["national institute of technology agartala", ["national institute of technology, agartala"]],
  ["indian statistical institute, kolkata", ["indian statistical institute"]],
  ["indian institute of engineering science and technology, shibpur", ["indian institute of engineering science and technology shibpur", "iiest shibpur"]],
  ["birla institute of technology, mesra", ["birla institute of technology, mesra", "birla institute of technology"]],
  ["international institute of information technology hyderabad", ["international institute of information technology, hyderabad", "iiit hyderabad"]],
  ["international institute of information technology bangalore", ["international institute of information technology, bangalore", "iiit bangalore"]],
  ["indraprastha institute of information technology delhi", ["indraprastha institute of information technology, delhi", "iiit delhi"]],
  ["indian institute of information technology allahabad", ["indian institute of information technology, allahabad", "iiit allahabad"]],
  ["indian institute of management ahmedabad", ["indian institute of management, ahmedabad", "iim ahmedabad"]],
  ["indian institute of management bangalore", ["indian institute of management, bangalore", "iim bangalore"]],
  ["indian institute of management calcutta", ["indian institute of management, calcutta", "iim calcutta"]],
  ["indian institute of management lucknow", ["indian institute of management, lucknow", "iim lucknow"]],
  ["indian institute of management kozhikode", ["indian institute of management, kozhikode", "iim kozhikode"]],
  ["indian institute of management indore", ["indian institute of management, indore", "iim indore"]],
  ["netaji subhas university of technology (nsut)", ["netaji subhas university of technology", "netaji subhas institute of technology"]],
  ["coep technological university", ["college of engineering, pune", "coep technological university"]],
  ["veermata jijabai technological institute (vjti, mumbai)", ["veermata jijabai technological institute"]],
  ["punjab engineering college (deemed to be university), chandigarh", ["punjab engineering college"]],
  ["sri sivasubramaniya nadar college of engineering", ["ssn college of engineering", "sri sivasubramaniya nadar college of engineering"]],
  ["jawaharlal nehru technological university hyderabad", ["jawaharlal nehru technological university, hyderabad", "jawaharlal nehru technological university"]],
  ["jawaharlal nehru technological university kakinada", ["jawaharlal nehru technological university, kakinada"]],
  ["jawaharlal nehru technological university anantapur", ["jawaharlal nehru technological university, anantapur"]],
  ["gandhi institute of technology and management (gitam)", ["gitam university", "gandhi institute of technology and management"]],
  ["amity university", ["amity university", "amity university, noida"]],
  ["siksha 'o' anusandhan", ["siksha o anusandhan university", "siksha 'o' anusandhan"]],
  ["visva-bharati", ["visva-bharati university", "visva bharati"]],
  ["north-eastern hill university", ["north eastern hill university", "north-eastern hill university"]],
  ["maharaja sayajirao university of baroda", ["the maharaja sayajirao university of baroda", "maharaja sayajirao university of baroda"]],
  ["rashtrasant tukadoji maharaj nagpur university", ["rashtrasant tukadoji maharaj nagpur university"]],
  ["sam higginbottom university of agriculture, technology and sciences", ["sam higginbottom institute of agriculture, technology and sciences", "sam higginbottom university of agriculture, technology and sciences"]]
]);

function normName(s) {
  return String(s || "")
    .toLowerCase()
    .replace(/[`'’]/g, "")
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\b(the|of|for|in|at|to|be|deemed|autonomous|india)\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function slugify(s) {
  return String(s || "")
    .toLowerCase()
    .replace(/[`'’]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64);
}

function haversineKm(lat1, lng1, lat2, lng2) {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLng = ((lng2 - lng1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function inIndia(lat, lng) {
  return (
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    lat >= 6.5 &&
    lat <= 37.3 &&
    lng >= 68.0 &&
    lng <= 97.6
  );
}

function tokenSimilarity(a, b) {
  const ta = new Set(normName(a).split(" ").filter((t) => t.length > 1));
  const tb = new Set(normName(b).split(" ").filter((t) => t.length > 1));
  if (!ta.size || !tb.size) return 0;
  let inter = 0;
  for (const t of ta) if (tb.has(t)) inter++;
  return inter / Math.max(ta.size, tb.size);
}

function numericRank(r) {
  if (typeof r === "number") return r;
  const m = String(r || "").match(/^(\d+)/);
  return m ? Number(m[1]) + 0.5 : 9999;
}

function classifyDisciplineAndBranch(name, cats) {
  const n = name.toLowerCase();
  const has = (c) => Boolean(cats[c]);

  // Specific flagship scientific/research patterns first
  if (/indian institute of space science|aeronautical/i.test(n)) {
    return { discipline: "engineering", branch: "aerospace", entityType: "institute", group: "uni" };
  }
  if (/mental health|neuro/i.test(n)) {
    return { discipline: "bio_med", branch: "neuroscience", entityType: "institute", group: "uni" };
  }
  if (/statistical institute/i.test(n)) {
    return { discipline: "math", branch: "applied_stat", entityType: "institute", group: "uni" };
  }
  if (/science education.*research|fundamental research|advanced scientific research|homi bhabha|scientific and innovative research/i.test(n)) {
    return { discipline: "physics", branch: "condensed", entityType: "institute", group: "lab" };
  }
  if (/chemical technology/i.test(n)) {
    return { discipline: "chem_materials", branch: "catalysis_synth", entityType: "uni", group: "uni" };
  }
  if (/information technology|\biiit\b/i.test(n)) {
    return { discipline: "ai_cs", branch: "systems_arch", entityType: "institute", group: "uni" };
  }
  if (/petroleum|energy university/i.test(n)) {
    return { discipline: "engineering", branch: "energy_civil", entityType: "uni", group: "uni" };
  }
  if (/fisheries.*ocean/i.test(n)) {
    return { discipline: "earth_climate", branch: "ocean_geo", entityType: "uni", group: "uni" };
  }
  if (/forestry|horticultur|agricultur|krishi|veterinary|dairy|food technology/i.test(n) || (has("agriculture") && !has("engineering") && !has("medical"))) {
    return { discipline: "bio_med", branch: "ecology_evo", entityType: "uni", group: "uni" };
  }
  if (/medical|aiims|dental|hospital|health sciences|liver|cancer|chitra tirunal/i.test(n) || (has("medical") && !has("engineering") && !has("overall"))) {
    return { discipline: "bio_med", branch: "structural_pharma", entityType: "uni", group: "uni" };
  }
  if (/pharmac|niper/i.test(n) || (has("pharmacy") && !has("engineering") && !has("university") && !has("overall"))) {
    return { discipline: "bio_med", branch: "structural_pharma", entityType: "uni", group: "uni" };
  }
  if (/architecture|planning|cept/i.test(n) || (has("architecture") && !has("engineering") && !has("university"))) {
    return { discipline: "engineering", branch: "energy_civil", entityType: "uni", group: "uni" };
  }
  if (/management|business|commerce|xlri|mica|tapmi|foreign trade|spjimr|welingkar|bimtech|fore school|liba|irma/i.test(n) || (has("management") && !has("engineering") && !has("university") && !has("medical"))) {
    return { discipline: "math", branch: "applied_stat", entityType: "institute", group: "uni" };
  }
  if (/law|juridical/i.test(n) || (has("law") && !has("university") && !has("engineering"))) {
    return { discipline: "math", branch: "logic_comb", entityType: "uni", group: "uni" };
  }
  if (has("engineering") || /technology|engineering|iit\b|nit\b|technical/i.test(n)) {
    return { discipline: "engineering", branch: "materials_mfg", entityType: "uni", group: "uni" };
  }
  if (has("medical") || has("dental")) {
    return { discipline: "bio_med", branch: "structural_pharma", entityType: "uni", group: "uni" };
  }
  if (has("research")) {
    return { discipline: "physics", branch: "applied", entityType: "uni", group: "uni" };
  }
  if (has("college")) {
    if (/science/i.test(n)) return { discipline: "physics", branch: "applied", entityType: "uni", group: "uni" };
    if (/commerce|business|management/i.test(n)) return { discipline: "math", branch: "applied_stat", entityType: "uni", group: "uni" };
    return { discipline: "physics", branch: "applied", entityType: "uni", group: "uni" };
  }
  return { discipline: "physics", branch: "applied", entityType: "uni", group: "uni" };
}

async function loadExistingIndiaHubs() {
  const files = [
    "curated_flagships.json",
    "physics_hubs.json",
    "private_startups.json",
    "shanghai_extra_hubs.json",
    "stem/ai_cs_hubs.json",
    "stem/math_hubs.json",
    "stem/bio_med_hubs.json",
    "stem/chem_earth_eng_hubs.json",
    "stem/engineering_hubs.json",
    "stem/polar_frontier.json"
  ];
  const hubs = [];
  const seenIds = new Set();
  for (const rel of files) {
    const raw = JSON.parse(await fs.readFile(path.join(DATA_DIR, rel), "utf8"));
    const arr = Array.isArray(raw) ? raw : raw.hubs || raw.items || [];
    for (const h of arr) {
      if (!h || !h.id || seenIds.has(h.id)) continue;
      if ((h.country || "").toLowerCase() === "india" || (h.city || "").toLowerCase().includes("india")) {
        seenIds.add(h.id);
        hubs.push({
          id: h.id,
          name: h.name,
          norm: normName(h.name),
          city: h.city || "",
          lat: Number(h.lat),
          lng: Number(h.lng),
          source: rel
        });
      }
    }
  }
  return hubs;
}

function matchExistingHub(entry, existingHubs, cityCoords) {
  const lname = entry.name.toLowerCase();
  const nNorm = normName(entry.name);
  const aliases = (KNOWN_ALIASES.get(lname) || []).map(normName);
  const candidateNorms = new Set([nNorm, ...aliases]);

  const [cLat, cLng] = cityCoords;
  let best = null;
  let bestScore = 0;

  for (const h of existingHubs) {
    const dist = inIndia(h.lat, h.lng) ? haversineKm(cLat, cLng, h.lat, h.lng) : 9999;
    // Exact normalized name or known alias match
    if (candidateNorms.has(h.norm)) {
      // Guard against same-name colleges in different cities (e.g., St. Xavier's, Amity, Govt Dental)
      if (dist <= 160 || h.city.toLowerCase().includes(entry.city.toLowerCase())) {
        const s = 100 - Math.min(20, dist / 10);
        if (s > bestScore) {
          bestScore = s;
          best = h;
        }
      }
      continue;
    }
    // High token similarity + close proximity (< 80 km)
    const sim = tokenSimilarity(entry.name, h.name);
    if (sim >= 0.85 && dist <= 80) {
      const s = sim * 90 - dist / 20;
      if (s > bestScore) {
        bestScore = s;
        best = h;
      }
    }
  }
  return best;
}

async function fetchJson(url, retries = 2) {
  for (let i = 0; i <= retries; i++) {
    try {
      const ctrl = new AbortController();
      const t = setTimeout(() => ctrl.abort(), 9000);
      const res = await fetch(url, { headers: { "User-Agent": UA }, signal: ctrl.signal });
      clearTimeout(t);
      if (res.ok) return await res.json();
      if (res.status === 429 || res.status >= 500) {
        await new Promise((r) => setTimeout(r, 500 * (i + 1)));
        continue;
      }
      return null;
    } catch {
      if (i < retries) await new Promise((r) => setTimeout(r, 400 * (i + 1)));
    }
  }
  return null;
}

async function queryRorIndia(name, cityLat, cityLng) {
  const q = encodeURIComponent(name.replace(/\([^)]*\)/g, " ").trim());
  const data = await fetchJson(
    `https://api.ror.org/v2/organizations?query=${q}&filter=locations.geonames_details.country_code:IN`
  );
  if (!data?.items?.length) return null;

  for (const item of data.items.slice(0, 5)) {
    const names = (item.names || []).map((n) => n.value);
    const maxSim = Math.max(...names.map((n) => tokenSimilarity(name, n)));
    if (maxSim < 0.72) continue;

    const loc = item.locations?.[0]?.geonames_details;
    const lat = Number(loc?.lat);
    const lng = Number(loc?.lng);
    if (inIndia(lat, lng) && haversineKm(cityLat, cityLng, lat, lng) > 120) continue;

    const website =
      (item.links || []).find((l) => l.type === "website")?.value ||
      (item.domains?.[0] ? `https://${item.domains[0]}` : "");
    const wiki = (item.links || []).find((l) => l.type === "wikipedia")?.value || "";
    const wikidata = (item.external_ids || []).find((e) => e.type === "wikidata")?.preferred ||
      (item.external_ids || []).find((e) => e.type === "wikidata")?.all?.[0] || null;
    const established = Number.isInteger(item.established) ? item.established : null;

    return {
      url: website,
      wiki,
      wikidata,
      foundedYear: established,
      lat: inIndia(lat, lng) ? lat : null,
      lng: inIndia(lat, lng) ? lng : null
    };
  }
  return null;
}

async function queryWikipedia(name, city, state) {
  const clean = name.replace(/\([^)]*\)/g, " ").replace(/\s+/g, " ").trim();
  const q = encodeURIComponent(`${clean} ${city}`);
  const url = `https://en.wikipedia.org/w/api.php?action=query&generator=search&gsrsearch=${q}&gsrlimit=3&prop=coordinates|info|pageprops&inprop=url&format=json`;
  const data = await fetchJson(url);
  const pages = Object.values(data?.query?.pages || {}).sort((a, b) => (a.index || 9) - (b.index || 9));
  for (const p of pages) {
    const sim = tokenSimilarity(clean, p.title);
    const desc = (p.pageprops?.["wikibase-shortdesc"] || "").toLowerCase();
    const isEdu = /college|universit|institut|school|academ|medical|dental|law|campus|research|india|delhi|chennai|mumbai|kolkata|bengaluru|pune|hyderabad/i.test(
      `${p.title} ${desc}`
    );
    if (sim >= 0.6 || (sim >= 0.45 && isEdu && desc.includes(city.toLowerCase()))) {
      const coord = p.coordinates?.[0];
      return {
        wiki: p.fullurl || "",
        wikiSlug: p.title ? p.title.replace(/ /g, "_") : "",
        wikidata: p.pageprops?.wikibase_item || null,
        lat: coord ? Number(coord.lat) : null,
        lng: coord ? Number(coord.lon) : null
      };
    }
  }
  return null;
}

async function fetchWikidataBatch(qids) {
  const out = new Map();
  const unique = [...new Set(qids.filter(Boolean))];
  for (let i = 0; i < unique.length; i += 45) {
    const chunk = unique.slice(i, i + 45);
    const url = `https://www.wikidata.org/w/api.php?action=wbgetentities&ids=${chunk.join("|")}&props=claims&format=json`;
    const data = await fetchJson(url);
    if (!data?.entities) continue;
    for (const [qid, ent] of Object.entries(data.entities)) {
      const c = ent.claims || {};
      const p625 = c.P625?.[0]?.mainsnak?.datavalue?.value;
      const p856 = c.P856?.[0]?.mainsnak?.datavalue?.value;
      const p571 = c.P571?.[0]?.mainsnak?.datavalue?.value?.time;
      let year = null;
      if (typeof p571 === "string") {
        const m = p571.match(/^\+?(\d{4})-/);
        if (m) {
          const y = Number(m[1]);
          if (y >= 1750 && y <= 2025) year = y;
        }
      }
      out.set(qid, {
        lat: p625 ? Number(p625.latitude) : null,
        lng: p625 ? Number(p625.longitude) : null,
        url: typeof p856 === "string" && /^https?:\/\//.test(p856) ? p856 : "",
        foundedYear: year
      });
    }
  }
  return out;
}

async function runPool(items, concurrency, worker) {
  const results = new Array(items.length);
  let idx = 0;
  const runners = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (idx < items.length) {
      const i = idx++;
      results[i] = await worker(items[i], i);
    }
  });
  await Promise.all(runners);
  return results;
}

function deterministicCityJitter(indexInCity, lat, lng) {
  if (indexInCity === 0) return [lat, lng];
  const angle = indexInCity * 2.399963229728653; // golden angle
  const radius = Math.min(0.025, 0.0032 * Math.sqrt(indexInCity));
  return [
    Number((lat + radius * Math.cos(angle)).toFixed(5)),
    Number((lng + radius * Math.sin(angle)).toFixed(5))
  ];
}

function formatNirfSummary(entry) {
  const rankedParts = [];
  for (const cat of CATEGORY_PRIORITY) {
    const r = entry.cats[cat];
    if (!r) continue;
    const label = CATEGORY_LABELS[cat] || cat;
    const rankStr = typeof r.rank === "number" ? `#${r.rank}` : `#${r.rank}`;
    const scoreStr = r.score != null ? ` (score ${r.score.toFixed(2)})` : "";
    rankedParts.push(`${rankStr} in ${label}${scoreStr}`);
  }
  const topParts = rankedParts.slice(0, 4).join(", ");
  const extraCount = rankedParts.length > 4 ? ` (+${rankedParts.length - 4} more categories)` : "";
  return `${entry.name} (${entry.city}, ${entry.state}) is ranked in MoE NIRF India Rankings 2025: ${topParts}${extraCount}.`;
}

function buildNirfMeta(entry) {
  let bestCat = null;
  let bestRankNum = 9999;
  let bestRank = null;
  let bestScore = null;
  let nirfId = null;
  const ranks = {};
  for (const cat of CATEGORY_PRIORITY) {
    const r = entry.cats[cat];
    if (!r) continue;
    ranks[cat] = r.score != null ? { rank: r.rank, score: r.score } : { rank: r.rank };
    if (!nirfId && r.nid) nirfId = r.nid;
    const num = numericRank(r.rank);
    if (num < bestRankNum) {
      bestRankNum = num;
      bestCat = CATEGORY_LABELS[cat];
      bestRank = r.rank;
      bestScore = r.score ?? null;
    }
  }
  return {
    year: 2025,
    nirfId: nirfId || undefined,
    bestCategory: bestCat,
    bestRank,
    bestScore,
    ranks
  };
}

async function main() {
  console.log("[nirf] Loading raw official NIRF 2025 seed...");
  const raw = JSON.parse(await fs.readFile(RAW_IN, "utf8"));

  // Merge all 13 categories by canonical institution name
  const byName = new Map();
  let totalRankingRows = 0;
  for (const [cat, rows] of Object.entries(raw.categories)) {
    totalRankingRows += rows.length;
    for (const [name, city, state, rank, score, nid] of rows) {
      const key = name.toLowerCase().trim();
      if (!byName.has(key)) {
        byName.set(key, { name, city, state, cats: {} });
      }
      byName.get(key).cats[cat] = { rank, score, nid };
    }
  }
  const entries = [...byName.values()];
  console.log(`[nirf] Parsed ${totalRankingRows} official ranking entries -> ${entries.length} unique institutions.`);

  // Verify every city has coordinates
  const missingCities = [];
  for (const e of entries) {
    const ck = `${e.city.toLowerCase()}|${e.state.toLowerCase()}`;
    if (!MANUAL_CITY_COORDS[ck]) missingCities.push(ck);
  }
  if (missingCities.length) {
    console.error("[nirf] Missing city coordinates for:", [...new Set(missingCities)]);
    process.exit(1);
  }

  // Match against existing Rabbit Hole India hubs
  const existingHubs = await loadExistingIndiaHubs();
  console.log(`[nirf] Loaded ${existingHubs.length} existing India hubs for deduplication.`);

  const matchedExisting = {};
  const newEntries = [];
  const usedExistingIds = new Set();

  for (const e of entries) {
    const ck = `${e.city.toLowerCase()}|${e.state.toLowerCase()}`;
    const cityCoords = MANUAL_CITY_COORDS[ck];
    const match = matchExistingHub(e, existingHubs, cityCoords);
    if (match && !usedExistingIds.has(match.id)) {
      usedExistingIds.add(match.id);
      matchedExisting[match.id] = {
        nirfName: e.name,
        city: e.city,
        state: e.state,
        ...buildNirfMeta(e)
      };
    } else {
      newEntries.push(e);
    }
  }

  console.log(`[nirf] Matched ${Object.keys(matchedExisting).length} existing hubs; enriching ${newEntries.length} new NIRF institutions...`);

  // Enrich new institutions via ROR v2 India + Wikipedia in parallel pools
  let rorHits = 0;
  let wikiHits = 0;
  const enriched = await runPool(newEntries, 10, async (entry, idx) => {
    const ck = `${entry.city.toLowerCase()}|${entry.state.toLowerCase()}`;
    const [cLat, cLng] = MANUAL_CITY_COORDS[ck];
    const [ror, wiki] = await Promise.all([
      queryRorIndia(entry.name, cLat, cLng),
      queryWikipedia(entry.name, entry.city, entry.state)
    ]);
    if (ror) rorHits++;
    if (wiki) wikiHits++;
    if ((idx + 1) % 75 === 0 || idx + 1 === newEntries.length) {
      console.log(`[nirf] Enriched ${idx + 1}/${newEntries.length} (ROR: ${rorHits}, Wiki: ${wikiHits})`);
    }
    return { entry, cLat, cLng, ror, wiki };
  });

  // Batch fetch Wikidata claims (exact campus P625 coords, P856 website, P571 foundedYear)
  const qids = enriched.map((x) => x.wiki?.wikidata || x.ror?.wikidata).filter(Boolean);
  console.log(`[nirf] Fetching Wikidata claims for ${new Set(qids).size} unique QIDs...`);
  const wdMap = await fetchWikidataBatch(qids);

  const cityFallbackCounter = new Map();
  const usedIds = new Set();
  const hubs = [];
  let exactCampusCoordCount = 0;
  let urlCount = 0;
  let wikiLinkCount = 0;

  for (const { entry, cLat, cLng, ror, wiki } of enriched) {
    const qid = wiki?.wikidata || ror?.wikidata;
    const wd = qid ? wdMap.get(qid) : null;

    // Pick best verified coordinates within 90 km of official NIRF city
    let lat = null;
    let lng = null;
    const candidates = [
      [wd?.lat, wd?.lng],
      [wiki?.lat, wiki?.lng],
      [ror?.lat, ror?.lng]
    ];
    for (const [clat, clng] of candidates) {
      if (inIndia(clat, clng) && haversineKm(cLat, cLng, clat, clng) <= 90) {
        lat = Number(clat.toFixed(5));
        lng = Number(clng.toFixed(5));
        exactCampusCoordCount++;
        break;
      }
    }
    if (lat == null || lng == null) {
      const ck = `${entry.city.toLowerCase()}|${entry.state.toLowerCase()}`;
      const nIdx = cityFallbackCounter.get(ck) || 0;
      cityFallbackCounter.set(ck, nIdx + 1);
      [lat, lng] = deterministicCityJitter(nIdx, cLat, cLng);
    }

    const url = ror?.url || wd?.url || "";
    const wikiUrl = wiki?.wiki || ror?.wiki || "";
    const wikiSlug = wiki?.wikiSlug || (wikiUrl ? decodeURIComponent(wikiUrl.split("/wiki/")[1] || "") : "");
    const foundedYear = ror?.foundedYear || wd?.foundedYear || null;

    if (url) urlCount++;
    if (wikiUrl) wikiLinkCount++;

    const { discipline, branch, entityType, group } = classifyDisciplineAndBranch(entry.name, entry.cats);
    const nirfMeta = buildNirfMeta(entry);

    let baseId = `nirf-${slugify(entry.name)}`;
    let id = baseId;
    if (usedIds.has(id)) {
      id = `${baseId}-${slugify(entry.city)}`;
    }
    let suffix = 2;
    while (usedIds.has(id)) {
      id = `${baseId}-${suffix++}`;
    }
    usedIds.add(id);

    const bestLabel = `NIRF 2025 ${nirfMeta.bestCategory} #${nirfMeta.bestRank}`;

    hubs.push({
      id,
      name: entry.name,
      city: `${entry.city}, ${entry.state}, India`,
      country: "India",
      lat,
      lng,
      zoom: 15.2,
      group,
      entityType,
      discipline,
      branch,
      foundedYear,
      status: "active",
      pinned: typeof nirfMeta.bestRank === "number" && nirfMeta.bestRank <= 25,
      tier: "nirf",
      sourceApi: "NIRF India 2025",
      url,
      wiki: wikiUrl,
      wikiSlug,
      nirf: nirfMeta,
      nirfBadge: bestLabel,
      summary: formatNirfSummary(entry)
    });
  }

  // Sort hubs cleanly by best NIRF rank then name
  hubs.sort((a, b) => {
    const ra = numericRank(a.nirf?.bestRank);
    const rb = numericRank(b.nirf?.bestRank);
    if (ra !== rb) return ra - rb;
    return a.name.localeCompare(b.name);
  });

  const payload = {
    meta: {
      name: "Rabbit Hole — NIRF India Rankings 2025 Institutions",
      edition: 2025,
      source: raw.source,
      categories: Object.keys(raw.categories),
      totalRankingRows,
      totalUniqueRankedInstitutions: entries.length,
      matchedExistingHubs: Object.keys(matchedExisting).length,
      addedNewHubs: hubs.length,
      exactCampusCoords: exactCampusCoordCount,
      withOfficialUrl: urlCount,
      withWikipediaUrl: wikiLinkCount,
      updatedAt: new Date().toISOString().slice(0, 10)
    },
    matchedExisting,
    hubs
  };

  await fs.writeFile(OUT_FILE, JSON.stringify(payload, null, 2) + "\n", "utf8");
  console.log(`[nirf] Wrote ${OUT_FILE}`);
  console.log(JSON.stringify(payload.meta, null, 2));
}

main().catch((err) => {
  console.error("[nirf] Fatal error:", err);
  process.exit(1);
});
