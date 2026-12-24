// The icon and colours that stand for a category, wherever one is shown.
import {
  BatteryCharging,
  Box,
  Cable,
  CircuitBoard,
  Cpu,
  Database,
  Fan,
  HardDrive,
  Headphones,
  Keyboard,
  Laptop,
  MemoryStick,
  Monitor,
  Mouse,
  PcCase,
  Router,
  Webcam,
  Zap,
  createLucideIcon,
} from 'lucide-react';

// Lucide's own graphics card, which the version used here doesn't have yet.
const Gpu = createLucideIcon('Gpu', [
  ['path', { d: 'M2 21V3', key: 'bracket' }],
  ['path', { d: 'M2 5h18a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2H2.26', key: 'board' }],
  ['path', { d: 'M7 17v3a1 1 0 0 0 1 1h5a1 1 0 0 0 1-1v-3', key: 'slot' }],
  ['circle', { cx: '16', cy: '10.5', r: '2', key: 'fan1' }],
  ['circle', { cx: '8', cy: '10.5', r: '2', key: 'fan2' }],
]);

const LOOKS = {
  cpu: { icon: Cpu, text: 'text-indigo-700', tile: 'from-indigo-100 to-indigo-50' },
  motherboard: { icon: CircuitBoard, text: 'text-sky-700', tile: 'from-sky-100 to-sky-50' },
  ram: { icon: MemoryStick, text: 'text-orange-700', tile: 'from-orange-100 to-orange-50' },
  gpu: { icon: Gpu, text: 'text-rose-700', tile: 'from-rose-100 to-rose-50' },
  ssd: { icon: HardDrive, text: 'text-emerald-700', tile: 'from-emerald-100 to-emerald-50' },
  hdd: { icon: Database, text: 'text-teal-700', tile: 'from-teal-100 to-teal-50' },
  'power-supply': { icon: Zap, text: 'text-yellow-700', tile: 'from-yellow-100 to-yellow-50' },
  'pc-case': { icon: PcCase, text: 'text-gray-700', tile: 'from-gray-200 to-gray-50' },
  'cpu-cooler': { icon: Fan, text: 'text-blue-700', tile: 'from-blue-100 to-blue-50' },
  monitor: { icon: Monitor, text: 'text-violet-700', tile: 'from-violet-100 to-violet-50' },
  laptop: { icon: Laptop, text: 'text-indigo-700', tile: 'from-indigo-100 to-indigo-50' },
  keyboard: { icon: Keyboard, text: 'text-fuchsia-700', tile: 'from-fuchsia-100 to-fuchsia-50' },
  mouse: { icon: Mouse, text: 'text-pink-700', tile: 'from-pink-100 to-pink-50' },
  headset: { icon: Headphones, text: 'text-purple-700', tile: 'from-purple-100 to-purple-50' },
  webcam: { icon: Webcam, text: 'text-red-700', tile: 'from-red-100 to-red-50' },
  ups: { icon: BatteryCharging, text: 'text-green-700', tile: 'from-green-100 to-green-50' },
  networking: { icon: Router, text: 'text-sky-700', tile: 'from-sky-100 to-sky-50' },
  accessories: { icon: Cable, text: 'text-stone-700', tile: 'from-stone-200 to-stone-50' },
};

// Categories that an admin adds later.
const OTHER = { icon: Box, text: 'text-gray-600', tile: 'from-gray-200 to-gray-50' };

export const categoryLook = (slug) => LOOKS[slug] ?? OTHER;
