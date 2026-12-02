export const MUSICAL_ROLES = [
  "vocalist",
  "guitarist",
  "bassist",
  "drummer",
  "keyboardist",
  "pianist",
  "percussionist",
  "violinist",
  "flautist",
  "composer",
  "producer",
  "sound_engineer",
  "other",
] as const;
export type MusicalRole = (typeof MUSICAL_ROLES)[number];

export const ROLE_LABELS: Record<MusicalRole, string> = {
  vocalist: "Vocalist",
  guitarist: "Guitarist",
  bassist: "Bassist",
  drummer: "Drummer",
  keyboardist: "Keyboardist",
  pianist: "Pianist",
  percussionist: "Percussionist",
  violinist: "Violinist",
  flautist: "Flautist",
  composer: "Composer",
  producer: "Music Producer",
  sound_engineer: "Sound Engineer",
  other: "Other",
};

export const EXPERIENCE_LEVELS = ["beginner", "intermediate", "advanced", "professional"] as const;
export type ExperienceLevel = (typeof EXPERIENCE_LEVELS)[number];
export const EXPERIENCE_LABELS: Record<ExperienceLevel, string> = {
  beginner: "Just starting",
  intermediate: "Play regularly",
  advanced: "Stage-ready",
  professional: "Professional",
};

export const GENRES = [
  "Rock",
  "Indie",
  "Pop",
  "Bollywood",
  "Hindustani Classical",
  "Carnatic",
  "Sufi",
  "Fusion",
  "Metal",
  "Blues",
  "Jazz",
  "Funk",
  "Hip-Hop",
  "Electronic",
  "Folk",
  "Acoustic",
  "R&B",
  "Punk",
  "Lo-fi",
  "Ghazal",
] as const;

export const INSTRUMENTS = [
  "Vocals",
  "Acoustic Guitar",
  "Electric Guitar",
  "Bass Guitar",
  "Drums",
  "Keyboard",
  "Piano",
  "Tabla",
  "Cajon",
  "Violin",
  "Flute",
  "Harmonium",
  "Ukulele",
  "Saxophone",
  "Sitar",
  "Dholak",
  "Synth",
  "DAW / Production",
] as const;

export const DEPARTMENTS = [
  "Computer Science & Engineering",
  "Artificial Intelligence & ML",
  "Electronics & Communication",
  "Electrical & Electronics",
  "Mechanical Engineering",
  "Civil Engineering",
  "Chemical Engineering",
  "Biotechnology",
  "Production Engineering",
  "Architecture",
  "Pharmacy",
  "Mathematics & Computing",
  "Physics",
  "Chemistry",
  "Management",
  "Hotel Management",
  "Other",
] as const;

export const ACADEMIC_YEARS = [
  { value: 1, label: "1st year" },
  { value: 2, label: "2nd year" },
  { value: 3, label: "3rd year" },
  { value: 4, label: "4th year" },
  { value: 5, label: "5th year" },
  { value: 6, label: "Postgrad / PhD" },
] as const;

export const BOOKING_PURPOSES = ["Practice", "Rehearsal", "Jam", "Recording", "Audition prep", "Lesson", "Other"] as const;

export const EVENT_TYPE_LABELS = {
  performance: "Live performance",
  festival: "Festival",
  jam: "Jam session",
  audition: "Audition",
  competition: "Competition",
  workshop: "Workshop",
  rehearsal: "Rehearsal",
  meeting: "Club meeting",
} as const;

export const EQUIPMENT_CATEGORY_LABELS = {
  guitar: "Guitar",
  bass: "Bass guitar",
  drums: "Drums",
  keyboard: "Keyboard",
  microphone: "Microphone",
  audio_interface: "Audio interface",
  speaker: "Speaker",
  amplifier: "Amplifier",
  cable: "Audio cable",
  instrument_cable: "Instrument cable",
  adapter: "Adapter",
  connector: "Connector",
  stand: "Stand",
  accessory: "Accessory",
  other: "Other",
} as const;
