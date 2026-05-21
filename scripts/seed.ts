import Database from 'better-sqlite3';
import path from 'path';
import fs from 'fs';

const dbDir = path.join(__dirname, '..', 'data', 'sqlite');
fs.mkdirSync(dbDir, { recursive: true });

const db = new Database(path.join(dbDir, 'yoga.db'));

db.exec(`
CREATE TABLE IF NOT EXISTS chakras (
  id INTEGER PRIMARY KEY,
  name_sanskrit TEXT NOT NULL,
  name_popular TEXT NOT NULL,
  location TEXT NOT NULL,
  element TEXT NOT NULL,
  bija_mantra TEXT NOT NULL,
  color TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS asanas (
  id INTEGER PRIMARY KEY,
  name_sanskrit TEXT NOT NULL,
  name_popular TEXT NOT NULL,
  category TEXT NOT NULL,
  level TEXT NOT NULL,
  benefits TEXT NOT NULL,
  chakras_activated TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS pranayamas (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  technique TEXT NOT NULL,
  duration_minutes INTEGER NOT NULL,
  effect TEXT NOT NULL,
  contraindications TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS series (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT NOT NULL,
  duration_minutes INTEGER NOT NULL,
  level TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS series_asanas (
  id INTEGER PRIMARY KEY,
  series_id INTEGER NOT NULL REFERENCES series(id),
  asana_id INTEGER NOT NULL REFERENCES asanas(id),
  order_index INTEGER NOT NULL,
  hold_seconds INTEGER NOT NULL
);
`);

// Clear existing data for idempotent seeding
db.exec(`
  DELETE FROM series_asanas;
  DELETE FROM series;
  DELETE FROM pranayamas;
  DELETE FROM asanas;
  DELETE FROM chakras;
`);

// Chakras — the 7 main energy centers
const insertChakra = db.prepare(`
  INSERT INTO chakras (id, name_sanskrit, name_popular, location, element, bija_mantra, color)
  VALUES (?, ?, ?, ?, ?, ?, ?)
`);

const chakras = [
  [1, 'Muladhara', 'Root Chakra', 'Base of the spine', 'Earth', 'LAM', 'Red'],
  [2, 'Svadhisthana', 'Sacral Chakra', 'Lower abdomen, below the navel', 'Water', 'VAM', 'Orange'],
  [3, 'Manipura', 'Solar Plexus Chakra', 'Upper abdomen, stomach area', 'Fire', 'RAM', 'Yellow'],
  [4, 'Anahata', 'Heart Chakra', 'Center of the chest', 'Air', 'YAM', 'Green'],
  [5, 'Vishuddha', 'Throat Chakra', 'Throat region', 'Ether/Space', 'HAM', 'Blue'],
  [6, 'Ajna', 'Third Eye Chakra', 'Between the eyebrows', 'Light', 'OM', 'Indigo'],
  [7, 'Sahasrara', 'Crown Chakra', 'Top of the head', 'Consciousness', 'AH', 'Violet/White'],
];

for (const c of chakras) insertChakra.run(...c);

// Asanas — 20 postures with full data
const insertAsana = db.prepare(`
  INSERT INTO asanas (id, name_sanskrit, name_popular, category, level, benefits, chakras_activated)
  VALUES (?, ?, ?, ?, ?, ?, ?)
`);

const asanas = [
  [1, 'Tadasana', 'Mountain Pose', 'standing', 'beginner',
    'Improves posture, strengthens thighs and ankles, firms abdomen. Develops steadiness and poise.',
    '1,7'],
  [2, 'Vrikshasana', 'Tree Pose', 'balancing', 'beginner',
    'Strengthens legs and core, improves balance and concentration, opens the hip.',
    '1,4'],
  [3, 'Adho Mukha Svanasana', 'Downward-Facing Dog', 'standing', 'beginner',
    'Stretches the hamstrings, calves, and shoulders. Energizes the body, relieves stress and mild depression.',
    '1,5,6'],
  [4, 'Balasana', 'Child\'s Pose', 'seated', 'beginner',
    'Gently stretches the hips, thighs, and ankles. Calms the brain and relieves stress and fatigue.',
    '1,6'],
  [5, 'Trikonasana', 'Triangle Pose', 'standing', 'beginner',
    'Stretches the legs, muscles around the knees and ankles. Stimulates digestion, relieves backache.',
    '1,2,3'],
  [6, 'Bhujangasana', 'Cobra Pose', 'backbend', 'beginner',
    'Strengthens the spine, opens the chest and lungs, stimulates abdominal organs, relieves stress.',
    '3,4,5'],
  [7, 'Setu Bandhasana', 'Bridge Pose', 'backbend', 'beginner',
    'Stretches the chest, neck, and spine. Calms the brain, reduces anxiety. Stimulates thyroid gland.',
    '1,4,5'],
  [8, 'Sirsasana', 'Headstand', 'inversion', 'advanced',
    'Strengthens shoulders, arms, and spine. Calms the brain. Stimulates pituitary and pineal glands.',
    '6,7'],
  [9, 'Savasana', 'Corpse Pose', 'seated', 'beginner',
    'Complete relaxation of body and mind. Reduces blood pressure, anxiety and insomnia. Integrates practice.',
    '1,2,3,4,5,6,7'],
  [10, 'Uttanasana', 'Standing Forward Fold', 'forward_fold', 'beginner',
    'Stretches the hamstrings and calves. Activates the abdominal muscles, relieves headache and anxiety.',
    '1,6'],
  [11, 'Virabhadrasana I', 'Warrior I', 'standing', 'beginner',
    'Strengthens shoulders, arms, legs, ankles. Stretches the chest, lungs, groin and hip. Builds focus.',
    '1,3,4'],
  [12, 'Virabhadrasana II', 'Warrior II', 'standing', 'beginner',
    'Strengthens legs and ankles. Stretches the groins, chest and lungs. Stimulates abdominal organs.',
    '1,2,3'],
  [13, 'Virabhadrasana III', 'Warrior III', 'balancing', 'intermediate',
    'Strengthens ankles, legs, shoulders, and back. Improves balance, posture, and full-body coordination.',
    '1,3'],
  [14, 'Paschimottanasana', 'Seated Forward Fold', 'forward_fold', 'beginner',
    'Stretches the spine, shoulders, and hamstrings. Calms anxiety, reduces fatigue. Improves digestion.',
    '1,2,3'],
  [15, 'Ardha Matsyendrasana', 'Half Lord of the Fishes / Seated Twist', 'twist', 'intermediate',
    'Stimulates the liver and kidneys. Stretches the shoulders, hips, and neck. Energizes the spine.',
    '2,3,5'],
  [16, 'Natarajasana', 'Dancer\'s Pose', 'balancing', 'advanced',
    'Stretches the thighs, groins, and abdomen. Strengthens legs and ankles. Develops grace and focus.',
    '1,4,6'],
  [17, 'Bakasana', 'Crow Pose', 'balancing', 'intermediate',
    'Strengthens arms, wrists, and abdomen. Stretches the upper back. Builds self-confidence and focus.',
    '1,3'],
  [18, 'Halasana', 'Plow Pose', 'inversion', 'intermediate',
    'Calms the brain, stimulates thyroid. Stretches the shoulders and spine. Reduces stress and fatigue.',
    '5,6,7'],
  [19, 'Sarvangasana', 'Shoulder Stand', 'inversion', 'intermediate',
    'Stimulates thyroid and parathyroid glands. Calms the brain, relieves insomnia and mild depression.',
    '5,6,7'],
  [20, 'Ustrasana', 'Camel Pose', 'backbend', 'intermediate',
    'Stretches the chest, abdomen, and throat. Strengthens the back. Improves posture and overcomes fatigue.',
    '2,3,4,5'],
  [21, 'Dhanurasana', 'Bow Pose', 'backbend', 'intermediate',
    'Stretches the entire front of the body. Strengthens the back muscles. Stimulates digestion and reduces constipation.',
    '2,3,4'],
];

for (const a of asanas) insertAsana.run(...a);

// Pranayamas — 8 breathing techniques
const insertPranayama = db.prepare(`
  INSERT INTO pranayamas (id, name, technique, duration_minutes, effect, contraindications)
  VALUES (?, ?, ?, ?, ?, ?)
`);

const pranayamas = [
  [1, 'Nadi Shodhana', 'Alternate nostril breathing: close right nostril, inhale through left; close left, exhale through right; inhale right; close right, exhale left. This completes one cycle.', 10, 'balancing',
    'Avoid during cold or nasal congestion'],
  [2, 'Kapalabhati', 'Passive inhale through both nostrils; short, sharp, forceful exhale contracting the abdomen. Perform 30–120 pumps per round followed by a retention.', 5, 'energizing',
    'Hypertension, heart disease, hernia, epilepsy, pregnancy, menstruation'],
  [3, 'Ujjayi', 'Inhale and exhale through the nose with a slight constriction at the back of the throat, producing a soft oceanic sound. Lengthens both inhale and exhale.', 10, 'calming',
    'Low blood pressure; practice gently if prone to headaches'],
  [4, 'Bhramari', 'Inhale deeply; on the exhale, make a humming bee sound with closed lips. Cover ears with thumbs and eyes with fingers for deeper internalization.', 5, 'calming',
    'Ear infections, severe depression. Avoid lying down.'],
  [5, 'Sitali', 'Curl the tongue into a tube; inhale through the curled tongue; exhale through the nose. Cools the body and calms the mind.', 5, 'calming',
    'Low blood pressure, respiratory disorders, excess mucus'],
  [6, 'Surya Bhedana', 'Inhale through the right nostril (solar/heating channel); retain briefly; exhale through the left nostril. Activates the sympathetic nervous system.', 8, 'energizing',
    'Hypertension, fever, epilepsy, heart disease; avoid in summer'],
  [7, 'Chandra Bhedana', 'Inhale through the left nostril (lunar/cooling channel); retain briefly; exhale through the right nostril. Activates the parasympathetic nervous system.', 8, 'calming',
    'Low blood pressure, depression; avoid in cold weather'],
  [8, 'Bhastrika', 'Bellows breath: forceful rapid inhale and exhale through the nose using the diaphragm, similar to a bellows. Generates heat and prana quickly.', 5, 'energizing',
    'Hypertension, heart disease, hernia, epilepsy, stroke, pregnancy'],
];

for (const p of pranayamas) insertPranayama.run(...p);

// Series — yoga sequences
const insertSeries = db.prepare(`
  INSERT INTO series (id, name, description, duration_minutes, level)
  VALUES (?, ?, ?, ?, ?)
`);

insertSeries.run(1, 'Surya Namaskar A', 'Sun Salutation A — classical 12-movement sequence performed at dawn to honor the sun. Builds heat, flexibility and strength.', 15, 'beginner');
insertSeries.run(2, 'Sequência para Iniciantes', 'A gentle 8-posture sequence ideal for those new to yoga. Focuses on alignment, breath awareness and building foundational strength.', 45, 'beginner');
insertSeries.run(3, 'Sequência para Ansiedade', 'A calming 6-posture sequence combining forward folds and restorative poses to activate the parasympathetic nervous system and reduce anxiety.', 30, 'beginner');

// series_asanas — link sequences to postures
const insertSeriesAsana = db.prepare(`
  INSERT INTO series_asanas (series_id, asana_id, order_index, hold_seconds)
  VALUES (?, ?, ?, ?)
`);

// Surya Namaskar A — 12 movements mapped to asana ids
// Uses: Tadasana(1), Uttanasana(10), DownDog(3), Bhujangasana(6), Savasana(9) and repeats
const surya = [
  [1, 1, 1, 5],   // Tadasana
  [1, 11, 2, 5],  // Virabhadrasana I (arms up, Urdhva Hastasana position)
  [1, 10, 3, 5],  // Uttanasana
  [1, 3, 4, 5],   // Adho Mukha Svanasana
  [1, 6, 5, 5],   // Bhujangasana
  [1, 3, 6, 5],   // Adho Mukha Svanasana
  [1, 6, 7, 5],   // Bhujangasana (Urdhva Mukha Svanasana)
  [1, 3, 8, 5],   // Adho Mukha Svanasana
  [1, 10, 9, 5],  // Uttanasana
  [1, 5, 10, 5],  // Trikonasana (Ardha Uttanasana)
  [1, 11, 11, 5], // Virabhadrasana I (arms up)
  [1, 1, 12, 5],  // Tadasana
];
for (const s of surya) insertSeriesAsana.run(...s);

// Sequência para Iniciantes — 8 postures
const beginner = [
  [2, 1, 1, 30],  // Tadasana
  [2, 11, 2, 30], // Virabhadrasana I
  [2, 12, 3, 30], // Virabhadrasana II
  [2, 5, 4, 30],  // Trikonasana
  [2, 3, 5, 30],  // Adho Mukha Svanasana
  [2, 4, 6, 60],  // Balasana
  [2, 14, 7, 60], // Paschimottanasana
  [2, 9, 8, 120], // Savasana
];
for (const b of beginner) insertSeriesAsana.run(...b);

// Sequência para Ansiedade — 6 postures
const anxiety = [
  [3, 4, 1, 90],  // Balasana
  [3, 14, 2, 60], // Paschimottanasana
  [3, 7, 3, 60],  // Setu Bandhasana
  [3, 10, 4, 60], // Uttanasana
  [3, 15, 5, 45], // Ardha Matsyendrasana
  [3, 9, 6, 180], // Savasana
];
for (const a of anxiety) insertSeriesAsana.run(...a);

db.close();
console.log('✓ yoga.db seeded successfully');
