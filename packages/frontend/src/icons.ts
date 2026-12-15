// The icon surface the templates use. A project imports icons from here rather than from
// lucide-react: the library is a dependency of this package, and pnpm's isolated layout would
// give a project that imported it directly a second copy (D-20261213). A screen that needs a
// new icon adds it here, so the surface stays one list rather than a transitive import.
export {
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronDown,
  Clock,
  Compass,
  FileText,
  Gauge,
  GitBranch,
  Info,
  Layers,
  ListTodo,
  LoaderCircle,
  LogOut,
  Mail,
  MapPin,
  Moon,
  Palette,
  Paperclip,
  ShieldCheck,
  Sparkles,
  Sun,
  TriangleAlert,
  X,
  Zap,
  type LucideIcon,
} from "lucide-react";
