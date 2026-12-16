export type CaptionStyleCategory =
  | 'Trending'
  | 'Viral'
  | 'Dynamic'
  | 'Bold'
  | 'Clean'
  | 'Elegant'
  | 'Aesthetic'
  | 'Cinematic'
  | 'Creative'
  | 'Fun'
  | 'Luxury'
  | 'Minimal';

export interface CaptionFontOption {
  id: string;
  label: string;
  category: string;
  stack: string;
}

export interface CaptionStyleBaseSpec {
  fontFamily: string;
  fontWeight: number;
  fontStyle?: 'normal' | 'italic';
  letterSpacing?: string;
  lineHeight?: number;
  textTransform?: 'none' | 'uppercase' | 'lowercase';
  color?: string;
  textShadow?: string;
  textStroke?: string;
}

export interface CaptionStyleActiveSpec {
  fontFamily?: string;
  fontWeight?: number;
  fontStyle?: 'normal' | 'italic';
  color?: string;
  background?: string;
  backgroundImage?: string;
  borderRadius?: string;
  padding?: string;
  textDecoration?: string;
  textShadow?: string;
  filter?: string;
  scale?: number;
}

export interface CaptionStylePreset {
  id: string;
  label: string;
  description: string;
  category: CaptionStyleCategory;
  sample: string;
  activeIndex: number;
  containerBg?: string;
  previewBg?: string;
  base: CaptionStyleBaseSpec;
  active: CaptionStyleActiveSpec;
}

export const CAPTION_FONT_OPTIONS: CaptionFontOption[] = [
  {
    "id": "Anton",
    "label": "Anton",
    "category": "Display",
    "stack": "\"Anton\", Impact, sans-serif"
  },
  {
    "id": "Archivo Black",
    "label": "Archivo Black",
    "category": "Display",
    "stack": "\"Archivo Black\", sans-serif"
  },
  {
    "id": "Bebas Neue",
    "label": "Bebas Neue",
    "category": "Display",
    "stack": "\"Bebas Neue\", sans-serif"
  },
  {
    "id": "Oswald",
    "label": "Oswald",
    "category": "Display",
    "stack": "\"Oswald\", sans-serif"
  },
  {
    "id": "Barlow Condensed",
    "label": "Barlow Condensed",
    "category": "Display",
    "stack": "\"Barlow Condensed\", sans-serif"
  },
  {
    "id": "Bungee",
    "label": "Bungee",
    "category": "Display",
    "stack": "\"Bungee\", sans-serif"
  },
  {
    "id": "Righteous",
    "label": "Righteous",
    "category": "Display",
    "stack": "\"Righteous\", sans-serif"
  },
  {
    "id": "Syne",
    "label": "Syne",
    "category": "Display",
    "stack": "\"Syne\", sans-serif"
  },
  {
    "id": "Titan One",
    "label": "Titan One",
    "category": "Display",
    "stack": "\"Titan One\", sans-serif"
  },
  {
    "id": "Ultra",
    "label": "Ultra",
    "category": "Display",
    "stack": "\"Ultra\", serif"
  },
  {
    "id": "League Spartan",
    "label": "League Spartan",
    "category": "Display",
    "stack": "\"League Spartan\", sans-serif"
  },
  {
    "id": "Montserrat",
    "label": "Montserrat",
    "category": "Sans",
    "stack": "\"Montserrat\", sans-serif"
  },
  {
    "id": "Poppins",
    "label": "Poppins",
    "category": "Sans",
    "stack": "\"Poppins\", sans-serif"
  },
  {
    "id": "Plus Jakarta Sans",
    "label": "Plus Jakarta Sans",
    "category": "Sans",
    "stack": "\"Plus Jakarta Sans\", sans-serif"
  },
  {
    "id": "DM Sans",
    "label": "DM Sans",
    "category": "Sans",
    "stack": "\"DM Sans\", sans-serif"
  },
  {
    "id": "Manrope",
    "label": "Manrope",
    "category": "Sans",
    "stack": "\"Manrope\", sans-serif"
  },
  {
    "id": "Space Grotesk",
    "label": "Space Grotesk",
    "category": "Sans",
    "stack": "\"Space Grotesk\", sans-serif"
  },
  {
    "id": "Figtree",
    "label": "Figtree",
    "category": "Sans",
    "stack": "\"Figtree\", sans-serif"
  },
  {
    "id": "Rubik",
    "label": "Rubik",
    "category": "Sans",
    "stack": "\"Rubik\", sans-serif"
  },
  {
    "id": "Work Sans",
    "label": "Work Sans",
    "category": "Sans",
    "stack": "\"Work Sans\", sans-serif"
  },
  {
    "id": "Nunito",
    "label": "Nunito",
    "category": "Sans",
    "stack": "\"Nunito\", sans-serif"
  },
  {
    "id": "Nunito Sans",
    "label": "Nunito Sans",
    "category": "Sans",
    "stack": "\"Nunito Sans\", sans-serif"
  },
  {
    "id": "Fredoka",
    "label": "Fredoka",
    "category": "Rounded",
    "stack": "\"Fredoka\", sans-serif"
  },
  {
    "id": "Baloo 2",
    "label": "Baloo 2",
    "category": "Rounded",
    "stack": "\"Baloo 2\", sans-serif"
  },
  {
    "id": "Playfair Display",
    "label": "Playfair Display",
    "category": "Serif",
    "stack": "\"Playfair Display\", Georgia, serif"
  },
  {
    "id": "DM Serif Display",
    "label": "DM Serif Display",
    "category": "Serif",
    "stack": "\"DM Serif Display\", Georgia, serif"
  },
  {
    "id": "Bodoni Moda",
    "label": "Bodoni Moda",
    "category": "Serif",
    "stack": "\"Bodoni Moda\", Georgia, serif"
  },
  {
    "id": "Cormorant Garamond",
    "label": "Cormorant Garamond",
    "category": "Serif",
    "stack": "\"Cormorant Garamond\", Georgia, serif"
  },
  {
    "id": "Lora",
    "label": "Lora",
    "category": "Serif",
    "stack": "\"Lora\", Georgia, serif"
  },
  {
    "id": "Prata",
    "label": "Prata",
    "category": "Serif",
    "stack": "\"Prata\", Georgia, serif"
  },
  {
    "id": "Great Vibes",
    "label": "Great Vibes",
    "category": "Script",
    "stack": "\"Great Vibes\", cursive"
  },
  {
    "id": "Dancing Script",
    "label": "Dancing Script",
    "category": "Script",
    "stack": "\"Dancing Script\", cursive"
  },
  {
    "id": "Pacifico",
    "label": "Pacifico",
    "category": "Script",
    "stack": "\"Pacifico\", cursive"
  },
  {
    "id": "Permanent Marker",
    "label": "Permanent Marker",
    "category": "Handwritten",
    "stack": "\"Permanent Marker\", cursive"
  },
  {
    "id": "Gloria Hallelujah",
    "label": "Gloria Hallelujah",
    "category": "Handwritten",
    "stack": "\"Gloria Hallelujah\", cursive"
  },
  {
    "id": "Kalam",
    "label": "Kalam",
    "category": "Handwritten",
    "stack": "\"Kalam\", cursive"
  },
  {
    "id": "JetBrains Mono",
    "label": "JetBrains Mono",
    "category": "Mono",
    "stack": "\"JetBrains Mono\", monospace"
  },
  {
    "id": "Roboto Mono",
    "label": "Roboto Mono",
    "category": "Mono",
    "stack": "\"Roboto Mono\", monospace"
  },
  {
    "id": "Mukta",
    "label": "Mukta (Devanagari)",
    "category": "Devanagari",
    "stack": "\"Mukta\", sans-serif"
  },
  {
    "id": "Noto Sans Devanagari",
    "label": "Noto Sans Devanagari",
    "category": "Devanagari",
    "stack": "\"Noto Sans Devanagari\", sans-serif"
  }
];

export const CAPTION_STYLE_PRESETS: CaptionStylePreset[] = [
  {
    "id": "viral-sprint",
    "label": "Viral Sprint",
    "description": "Center IRL neon-glow pop captions",
    "category": "Trending",
    "sample": "GIVE THIS AWAY",
    "activeIndex": 1,
    "previewBg": "#14161A",
    "base": {
      "fontFamily": "Montserrat",
      "fontWeight": 900,
      "textTransform": "uppercase",
      "letterSpacing": "0.01em",
      "lineHeight": 1.12,
      "color": "#FFFFFF",
      "textShadow": "0 3px 10px rgba(0,0,0,0.95), 0 0 18px rgba(0,0,0,0.75)",
      "textStroke": "0.8px rgba(0,0,0,0.75)"
    },
    "active": {
      "color": "#39FF14",
      "textShadow": "0 0 16px rgba(57,255,20,0.75), 0 3px 10px rgba(0,0,0,0.95)",
      "scale": 1.07
    }
  },
  {
    "id": "streamer-seam-pop",
    "label": "Streamer Seam Pop",
    "description": "1-word seam pop · Alternating neon highlights",
    "category": "Viral",
    "sample": "CLUTCH!",
    "activeIndex": 0,
    "previewBg": "#09090B",
    "base": {
      "fontFamily": "Anton",
      "fontWeight": 900,
      "textTransform": "uppercase",
      "letterSpacing": "0.02em",
      "lineHeight": 0.96,
      "color": "#FFFFFF",
      "textShadow": "0 4px 10px rgba(0,0,0,0.96), 0 0 2px #000000",
      "textStroke": "2.4px #000000"
    },
    "active": {
      "fontFamily": "Anton",
      "fontWeight": 900,
      "color": "#FACC15",
      "textShadow": "0 4px 12px rgba(0,0,0,0.98), 0 0 14px rgba(250,204,21,0.5)",
      "scale": 1.16
    }
  },
  {
    "id": "bold-pop",
    "label": "Bold Pop",
    "description": "High-impact word pop",
    "category": "Viral",
    "sample": "YOUR STORY NOW",
    "activeIndex": 0,
    "base": {
      "fontFamily": "Plus Jakarta Sans",
      "fontWeight": 800,
      "textTransform": "uppercase",
      "letterSpacing": "-0.02em",
      "color": "#ffffff",
      "textShadow": "0 2px 8px rgba(0,0,0,0.85)"
    },
    "active": {
      "color": "#ffffff",
      "background": "#EA580C",
      "borderRadius": "0.24em",
      "padding": "0.02em 0.22em",
      "scale": 1.06
    }
  },
  {
    "id": "clean",
    "label": "Clean Minimal",
    "description": "Crisp minimal legibility",
    "category": "Clean",
    "sample": "Your story clearly",
    "activeIndex": 1,
    "base": {
      "fontFamily": "DM Sans",
      "fontWeight": 600,
      "color": "#ffffff",
      "textShadow": "0 1px 6px rgba(0,0,0,0.9)"
    },
    "active": {
      "color": "#FDE047"
    }
  },
  {
    "id": "podcast",
    "label": "Podcast Boxed",
    "description": "Contrast pill backdrop",
    "category": "Clean",
    "sample": "Your story live",
    "activeIndex": 1,
    "containerBg": "rgba(20, 20, 19, 0.86)",
    "base": {
      "fontFamily": "Plus Jakarta Sans",
      "fontWeight": 700,
      "color": "#ffffff"
    },
    "active": {
      "color": "#FB923C",
      "scale": 1.05
    }
  },
  {
    "id": "editorial",
    "label": "Editorial Serif",
    "description": "Warm documentary style",
    "category": "Elegant",
    "sample": "Your story unfolds",
    "activeIndex": 1,
    "base": {
      "fontFamily": "Playfair Display",
      "fontWeight": 600,
      "fontStyle": "italic",
      "color": "#FAF9F7",
      "textShadow": "0 2px 6px rgba(0,0,0,0.9)"
    },
    "active": {
      "color": "#FDE047"
    }
  },
  {
    "id": "cinematic",
    "label": "Cinematic",
    "description": "Layered editorial",
    "category": "Trending",
    "sample": "Eighteen months ago",
    "activeIndex": 1,
    "base": {
      "fontFamily": "Plus Jakarta Sans",
      "fontWeight": 800,
      "color": "#ffffff",
      "textShadow": "0 0.5px 1.2px rgba(0,0,0,0.5)"
    },
    "active": {
      "fontFamily": "Playfair Display",
      "fontWeight": 800,
      "fontStyle": "italic",
      "scale": 1.18,
      "color": "#7dd3fc",
      "backgroundImage": "linear-gradient(180deg, #2563eb 0%, #7dd3fc 100%)",
      "filter": "drop-shadow(0 2px 3px rgba(0,0,0,0.55))"
    }
  },
  {
    "id": "luxe",
    "label": "Luxe",
    "description": "Gold display serif",
    "category": "Trending",
    "sample": "Timeless by design",
    "activeIndex": 1,
    "base": {
      "fontFamily": "Plus Jakarta Sans",
      "fontWeight": 800,
      "color": "#fffaf0",
      "textShadow": "0 0.5px 1.2px rgba(0,0,0,0.5)"
    },
    "active": {
      "fontFamily": "Playfair Display",
      "fontWeight": 800,
      "fontStyle": "italic",
      "scale": 1.18,
      "color": "#fdf0c4",
      "backgroundImage": "linear-gradient(180deg, #fdf0c4 0%, #e8b923 100%)",
      "filter": "drop-shadow(0 2px 3px rgba(0,0,0,0.55))"
    }
  },
  {
    "id": "noir",
    "label": "Noir",
    "description": "Heavy ink serif",
    "category": "Trending",
    "sample": "Built different now",
    "activeIndex": 1,
    "base": {
      "fontFamily": "Plus Jakarta Sans",
      "fontWeight": 800,
      "color": "#ffffff",
      "textShadow": "0 0.5px 1.2px rgba(0,0,0,0.5)"
    },
    "active": {
      "fontFamily": "Playfair Display",
      "fontWeight": 800,
      "scale": 1.18,
      "color": "#3f3f46",
      "backgroundImage": "linear-gradient(180deg, #3f3f46 0%, #18181b 100%)",
      "filter": "drop-shadow(0 2px 3px rgba(0,0,0,0.55))"
    },
    "previewBg": "#5c5c68"
  },
  {
    "id": "blush",
    "label": "Blush",
    "description": "Soft pink gradient",
    "category": "Trending",
    "sample": "Almost perfect today",
    "activeIndex": 1,
    "base": {
      "fontFamily": "Plus Jakarta Sans",
      "fontWeight": 800,
      "color": "#fff5f7",
      "textShadow": "0 0.5px 1.2px rgba(0,0,0,0.5)"
    },
    "active": {
      "fontFamily": "Playfair Display",
      "fontWeight": 800,
      "fontStyle": "italic",
      "scale": 1.18,
      "color": "#ffe4e6",
      "backgroundImage": "linear-gradient(180deg, #ffe4e6 0%, #f9a8d4 100%)",
      "filter": "drop-shadow(0 2px 3px rgba(0,0,0,0.55))"
    }
  },
  {
    "id": "headline",
    "label": "Headline",
    "description": "Poster condensed",
    "category": "Trending",
    "sample": "This changed everything",
    "activeIndex": 1,
    "base": {
      "fontFamily": "Plus Jakarta Sans",
      "fontWeight": 800,
      "color": "#ffffff",
      "textShadow": "0 0.5px 1.2px rgba(0,0,0,0.5)"
    },
    "active": {
      "fontFamily": "Anton",
      "fontWeight": 400,
      "scale": 1.18,
      "color": "#ffffff",
      "backgroundImage": "linear-gradient(180deg, #ffffff 0%, #e6e6ea 100%)",
      "filter": "drop-shadow(0 2px 3px rgba(0,0,0,0.55))"
    }
  },
  {
    "id": "modern",
    "label": "Modern",
    "description": "Italic sans hero",
    "category": "Trending",
    "sample": "Make it obvious",
    "activeIndex": 1,
    "base": {
      "fontFamily": "Plus Jakarta Sans",
      "fontWeight": 800,
      "color": "#ffffff",
      "textShadow": "0 0.5px 1.2px rgba(0,0,0,0.5)"
    },
    "active": {
      "fontFamily": "Montserrat",
      "fontWeight": 900,
      "fontStyle": "italic",
      "scale": 1.18,
      "color": "#7dd3fc",
      "backgroundImage": "linear-gradient(180deg, #2563eb 0%, #7dd3fc 100%)",
      "filter": "drop-shadow(0 2px 3px rgba(0,0,0,0.55))"
    }
  },
  {
    "id": "monogram",
    "label": "Monogram",
    "description": "Quiet and pale",
    "category": "Trending",
    "sample": "Simply better today",
    "activeIndex": 1,
    "base": {
      "fontFamily": "Plus Jakarta Sans",
      "fontWeight": 800,
      "color": "#ffffff",
      "textShadow": "0 0.5px 1.2px rgba(0,0,0,0.5)"
    },
    "active": {
      "fontFamily": "Playfair Display",
      "fontWeight": 800,
      "fontStyle": "italic",
      "scale": 1.18,
      "color": "#ffffff",
      "backgroundImage": "linear-gradient(180deg, #ffffff 0%, #e6e6ea 100%)",
      "filter": "drop-shadow(0 2px 3px rgba(0,0,0,0.55))"
    }
  },
  {
    "id": "prime",
    "label": "Prime",
    "description": "Viral short-form",
    "category": "Trending",
    "sample": "WAIT FOR IT",
    "activeIndex": 1,
    "base": {
      "fontFamily": "Anton",
      "fontWeight": 400,
      "letterSpacing": "0.005em",
      "textTransform": "uppercase",
      "color": "#ffffff",
      "textShadow": "0 0.6px 1.4px rgba(0,0,0,0.75)",
      "textStroke": "1px #000000",
      "lineHeight": 1.08
    },
    "active": {
      "color": "#c9f31d",
      "scale": 1.16
    }
  },
  {
    "id": "impactful",
    "label": "Impactful",
    "description": "Green box karaoke",
    "category": "Trending",
    "sample": "THIS CHANGES EVERYTHING",
    "activeIndex": 1,
    "base": {
      "fontFamily": "Archivo Black",
      "fontWeight": 400,
      "textTransform": "uppercase",
      "color": "#ffffff",
      "textShadow": "0 0.5px 1.4px rgba(0,0,0,0.7)",
      "textStroke": "1px #0a0a0f",
      "lineHeight": 1.1
    },
    "active": {
      "color": "#0a0a0f",
      "background": "#00e676",
      "borderRadius": "0.24em",
      "padding": "0 0.16em"
    }
  },
  {
    "id": "beast",
    "label": "Beast",
    "description": "Loud yellow",
    "category": "Trending",
    "sample": "GO BIG",
    "activeIndex": 0,
    "base": {
      "fontFamily": "Anton",
      "fontWeight": 400,
      "letterSpacing": "0.004em",
      "textTransform": "uppercase",
      "color": "#ffffff",
      "textShadow": "0 0.5px 1.4px rgba(0,0,0,0.7)",
      "textStroke": "1px #0a0a0f",
      "lineHeight": 1.1
    },
    "active": {
      "color": "#0a0a0f",
      "background": "#ffd60a",
      "borderRadius": "0.24em",
      "padding": "0 0.16em"
    }
  },
  {
    "id": "purple-pop",
    "label": "Purple Pop",
    "description": "Keyword on a purple box",
    "category": "Trending",
    "sample": "This food is incredible.",
    "activeIndex": 1,
    "base": {
      "fontFamily": "Plus Jakarta Sans",
      "fontWeight": 800,
      "color": "#ffffff",
      "textShadow": "0 0.3px 1.6px rgba(0,0,0,0.6)"
    },
    "active": {
      "color": "#ffffff",
      "background": "#7c4dff",
      "borderRadius": "0.24em",
      "padding": "0 0.16em"
    }
  },
  {
    "id": "ribbon",
    "label": "Ribbon",
    "description": "Serif on a red ribbon",
    "category": "Trending",
    "sample": "It is a beautiful day",
    "activeIndex": 1,
    "base": {
      "fontFamily": "Playfair Display",
      "fontWeight": 700,
      "color": "#ffffff",
      "textShadow": "0 0.3px 1.6px rgba(0,0,0,0.55)"
    },
    "active": {
      "color": "#ffffff",
      "background": "#c62828",
      "borderRadius": "0.24em",
      "padding": "0 0.16em"
    }
  },
  {
    "id": "neon-script",
    "label": "Neon Script",
    "description": "Pink neon handwriting",
    "category": "Trending",
    "sample": "So tonight is going to",
    "activeIndex": 1,
    "base": {
      "fontFamily": "Great Vibes",
      "fontWeight": 400,
      "color": "#ff8ae8",
      "textShadow": "0 0.3px 2.4px rgba(40,0,30,0.7)"
    },
    "active": {
      "color": "#ffffff",
      "textShadow": "0 0 10px rgba(244,114,182,0.9), 0 0 22px rgba(236,72,153,0.55)"
    }
  },
  {
    "id": "arc",
    "label": "Arc",
    "description": "Serif capitals on a curve",
    "category": "Trending",
    "sample": "How to do this effect",
    "activeIndex": 1,
    "base": {
      "fontFamily": "Playfair Display",
      "fontWeight": 700,
      "letterSpacing": "-0.005em",
      "textTransform": "uppercase",
      "color": "#ffffff",
      "textShadow": "0 0.3px 2px rgba(0,0,0,0.35)",
      "lineHeight": 0.95
    },
    "active": {
      "color": "#8b5cf6"
    }
  },
  {
    "id": "listing",
    "label": "Listing",
    "description": "Big white editorial serif",
    "category": "Trending",
    "sample": "Don't make this mistake",
    "activeIndex": 1,
    "base": {
      "fontFamily": "DM Serif Display",
      "fontWeight": 400,
      "color": "#ffffff",
      "textShadow": "0 0.3px 2.2px rgba(0,0,0,0.4)",
      "lineHeight": 1
    },
    "active": {
      "color": "#8b5cf6"
    }
  },
  {
    "id": "signal",
    "label": "Signal",
    "description": "Black on a green bar",
    "category": "Trending",
    "sample": "Hello, I'm Doctor Smith",
    "activeIndex": 1,
    "base": {
      "fontFamily": "Bebas Neue",
      "fontWeight": 400,
      "letterSpacing": "0.004em",
      "textTransform": "uppercase",
      "color": "#0a0a0f"
    },
    "active": {
      "color": "#ffffff"
    },
    "containerBg": "#00e676"
  },
  {
    "id": "neon-pulse",
    "label": "Neon Pulse",
    "description": "Cyan glow",
    "category": "Trending",
    "sample": "THE FUTURE IS HERE",
    "activeIndex": 1,
    "base": {
      "fontFamily": "Poppins",
      "fontWeight": 900,
      "letterSpacing": "0.008em",
      "textTransform": "uppercase",
      "color": "#ffffff",
      "textStroke": "1px #0a0a0f",
      "lineHeight": 1.1
    },
    "active": {
      "color": "#22d3ee",
      "textShadow": "0 0 10px rgba(34,211,238,0.85), 0 0 22px rgba(34,211,238,0.5)"
    }
  },
  {
    "id": "karaoke",
    "label": "Karaoke",
    "description": "Word by word",
    "category": "Trending",
    "sample": "SING IT WITH ME",
    "activeIndex": 1,
    "base": {
      "fontFamily": "Montserrat",
      "fontWeight": 900,
      "textTransform": "uppercase",
      "color": "#ffffff",
      "textShadow": "0 0.5px 1.4px rgba(0,0,0,0.7)",
      "textStroke": "1px #0a0a0f",
      "lineHeight": 1.1
    },
    "active": {
      "color": "#ffffff",
      "background": "#a855f7",
      "borderRadius": "0.24em",
      "padding": "0 0.16em"
    }
  },
  {
    "id": "pop-highlight",
    "label": "Pop Highlight",
    "description": "Spoken word lights up",
    "category": "Trending",
    "sample": "THIS IS HOW",
    "activeIndex": 1,
    "base": {
      "fontFamily": "Montserrat",
      "fontWeight": 900,
      "textTransform": "uppercase",
      "color": "#ffffff",
      "textShadow": "0 0.5px 1.4px rgba(0,0,0,0.7)",
      "textStroke": "1px #0a0a0f",
      "lineHeight": 1.1
    },
    "active": {
      "color": "#00e676"
    }
  },
  {
    "id": "hot-take",
    "label": "Hot Take",
    "description": "Red underline",
    "category": "Trending",
    "sample": "NOBODY TELLS YOU THIS",
    "activeIndex": 1,
    "base": {
      "fontFamily": "Bebas Neue",
      "fontWeight": 400,
      "letterSpacing": "0.012em",
      "textTransform": "uppercase",
      "color": "#ffffff",
      "textShadow": "0 0.5px 1.4px rgba(0,0,0,0.7)",
      "textStroke": "1px #0a0a0f",
      "lineHeight": 1.1
    },
    "active": {
      "color": "#ff2d55",
      "textDecoration": "underline"
    }
  },
  {
    "id": "slam",
    "label": "Slam",
    "description": "Heavy entrance",
    "category": "Bold",
    "sample": "DROP EVERYTHING",
    "activeIndex": 0,
    "base": {
      "fontFamily": "Archivo Black",
      "fontWeight": 400,
      "textTransform": "uppercase",
      "color": "#ffffff",
      "textShadow": "0 0.5px 1.4px rgba(0,0,0,0.7)",
      "textStroke": "1px #0a0a0f",
      "lineHeight": 1.1
    },
    "active": {
      "color": "#ff7a00"
    }
  },
  {
    "id": "shockwave",
    "label": "Shockwave",
    "description": "Shake on entry",
    "category": "Bold",
    "sample": "BOOM",
    "activeIndex": 0,
    "base": {
      "fontFamily": "Anton",
      "fontWeight": 400,
      "textTransform": "uppercase",
      "color": "#ffffff",
      "textShadow": "0 0.5px 1.4px rgba(0,0,0,0.7)",
      "textStroke": "1px #0a0a0f",
      "lineHeight": 1.1
    },
    "active": {
      "color": "#ff2d55"
    }
  },
  {
    "id": "blockbuster",
    "label": "Blockbuster",
    "description": "Trailer titles",
    "category": "Bold",
    "sample": "COMING SOON",
    "activeIndex": 0,
    "base": {
      "fontFamily": "Oswald",
      "fontWeight": 600,
      "letterSpacing": "0.026000000000000002em",
      "textTransform": "uppercase",
      "color": "#ffffff",
      "textShadow": "0 0.5px 2.2px rgba(0,0,0,0.7)",
      "textStroke": "1px #0a0a0f",
      "lineHeight": 1.1
    },
    "active": {
      "color": "#8b5cf6"
    }
  },
  {
    "id": "stamp",
    "label": "Stamp",
    "description": "Flips into place",
    "category": "Bold",
    "sample": "SOLD OUT",
    "activeIndex": 0,
    "base": {
      "fontFamily": "Archivo Black",
      "fontWeight": 400,
      "textTransform": "uppercase",
      "color": "#ffffff",
      "lineHeight": 1.1
    },
    "active": {
      "color": "#8b5cf6"
    }
  },
  {
    "id": "flash",
    "label": "Flash",
    "description": "Zooms out to land",
    "category": "Bold",
    "sample": "LOOK CLOSER",
    "activeIndex": 0,
    "base": {
      "fontFamily": "Bebas Neue",
      "fontWeight": 400,
      "letterSpacing": "0.013999999999999999em",
      "textTransform": "uppercase",
      "color": "#ffffff",
      "textShadow": "0 0.5px 1.4px rgba(0,0,0,0.7)",
      "textStroke": "1px #0a0a0f",
      "lineHeight": 1.1
    },
    "active": {
      "color": "#ffd60a",
      "scale": 1.16
    }
  },
  {
    "id": "hollow",
    "label": "Hollow",
    "description": "Outlined letters",
    "category": "Bold",
    "sample": "PURE EDGE",
    "activeIndex": 0,
    "base": {
      "fontFamily": "Anton",
      "fontWeight": 400,
      "textTransform": "uppercase",
      "color": "rgba(0,0,0,0)",
      "textStroke": "1px #ffffff",
      "lineHeight": 1.1
    },
    "active": {
      "color": "#ffffff"
    }
  },
  {
    "id": "prism-pro",
    "label": "Prism Pro",
    "description": "Professional business",
    "category": "Clean",
    "sample": "Revenue grew 40%",
    "activeIndex": 1,
    "base": {
      "fontFamily": "Plus Jakarta Sans",
      "fontWeight": 600,
      "color": "#ffffff",
      "lineHeight": 1.35
    },
    "active": {
      "color": "#3b82f6"
    }
  },
  {
    "id": "broadcast",
    "label": "Broadcast",
    "description": "News lower-third",
    "category": "Clean",
    "sample": "Live from the studio",
    "activeIndex": 1,
    "base": {
      "fontFamily": "Plus Jakarta Sans",
      "fontWeight": 600,
      "color": "#ffffff"
    },
    "active": {
      "color": "#22d3ee"
    },
    "containerBg": "rgba(15, 23, 42, 0.86)"
  },
  {
    "id": "crisp",
    "label": "Crisp",
    "description": "No box, all clarity",
    "category": "Clean",
    "sample": "Simple and readable",
    "activeIndex": 1,
    "base": {
      "fontFamily": "Montserrat",
      "fontWeight": 800,
      "color": "#ffffff",
      "textShadow": "0 0.3px 1.6px rgba(0,0,0,0.65)",
      "textStroke": "1px #0a0a0f"
    },
    "active": {
      "color": "#ffd60a"
    }
  },
  {
    "id": "anchor",
    "label": "Anchor",
    "description": "Condensed and calm",
    "category": "Clean",
    "sample": "Everything you need",
    "activeIndex": 1,
    "base": {
      "fontFamily": "Oswald",
      "fontWeight": 500,
      "letterSpacing": "0.004em",
      "color": "#ffffff"
    },
    "active": {
      "color": "#00e676"
    }
  },
  {
    "id": "studio",
    "label": "Studio",
    "description": "Focus pull",
    "category": "Clean",
    "sample": "Made in the browser",
    "activeIndex": 1,
    "base": {
      "fontFamily": "Plus Jakarta Sans",
      "fontWeight": 800,
      "color": "#ffffff",
      "textShadow": "0 0.3px 1.2px rgba(0,0,0,0.6)",
      "textStroke": "1px #0a0a0f"
    },
    "active": {
      "color": "#a855f7"
    }
  },
  {
    "id": "soft-card",
    "label": "Soft Card",
    "description": "Rounded and friendly",
    "category": "Clean",
    "sample": "Take your time",
    "activeIndex": 1,
    "base": {
      "fontFamily": "Poppins",
      "fontWeight": 700,
      "color": "#ffffff"
    },
    "active": {
      "color": "#ff2d9a"
    },
    "containerBg": "rgba(24, 24, 27, 0.78)"
  },
  {
    "id": "bloom",
    "label": "Bloom",
    "description": "Lifestyle serif",
    "category": "Elegant",
    "sample": "Slow mornings",
    "activeIndex": 0,
    "base": {
      "fontFamily": "Playfair Display",
      "fontWeight": 600,
      "letterSpacing": "0.006em",
      "color": "#fdfcfb",
      "textShadow": "0 0.4px 2.2px rgba(0,0,0,0.42)",
      "lineHeight": 1.32
    },
    "active": {
      "color": "#e8b4b8"
    }
  },
  {
    "id": "editorial-elegant",
    "label": "Editorial Caps",
    "description": "Magazine caps",
    "category": "Elegant",
    "sample": "THE ART OF LESS",
    "activeIndex": 1,
    "base": {
      "fontFamily": "Playfair Display",
      "fontWeight": 800,
      "letterSpacing": "0.03em",
      "textTransform": "uppercase",
      "color": "#ffffff",
      "textShadow": "0 0.3px 2px rgba(0,0,0,0.5)",
      "lineHeight": 1.4
    },
    "active": {
      "color": "#8b5cf6"
    }
  },
  {
    "id": "spotlight",
    "label": "Spotlight",
    "description": "Warm and lit",
    "category": "Elegant",
    "sample": "Timeless by design",
    "activeIndex": 1,
    "base": {
      "fontFamily": "Playfair Display",
      "fontWeight": 600,
      "color": "#ffffff",
      "textShadow": "0 0.3px 2px rgba(0,0,0,0.55)"
    },
    "active": {
      "color": "#ffb300"
    }
  },
  {
    "id": "whisper",
    "label": "Whisper",
    "description": "Barely there",
    "category": "Elegant",
    "sample": "breathe",
    "activeIndex": 0,
    "base": {
      "fontFamily": "Plus Jakarta Sans",
      "fontWeight": 500,
      "letterSpacing": "0.026000000000000002em",
      "textTransform": "uppercase",
      "color": "#ffffff",
      "textShadow": "0 0.3px 2.4px rgba(0,0,0,0.5)"
    },
    "active": {
      "color": "#8b5cf6"
    }
  },
  {
    "id": "halo",
    "label": "Halo",
    "description": "Soft warm glow",
    "category": "Elegant",
    "sample": "A quiet evening",
    "activeIndex": 1,
    "base": {
      "fontFamily": "Playfair Display",
      "fontWeight": 600,
      "color": "#ffffff"
    },
    "active": {
      "color": "#ffb877",
      "textShadow": "0 0 12px rgba(253,224,71,0.75)"
    }
  },
  {
    "id": "couture",
    "label": "Couture",
    "description": "Runway spacing",
    "category": "Elegant",
    "sample": "NEW SEASON",
    "activeIndex": 0,
    "base": {
      "fontFamily": "Montserrat",
      "fontWeight": 600,
      "letterSpacing": "0.045em",
      "textTransform": "uppercase",
      "color": "#ffffff",
      "textShadow": "0 0.3px 1.8px rgba(0,0,0,0.45)"
    },
    "active": {
      "color": "#8b5cf6"
    }
  },
  {
    "id": "marker",
    "label": "Marker",
    "description": "Handwritten",
    "category": "Fun",
    "sample": "so good!",
    "activeIndex": 0,
    "base": {
      "fontFamily": "Permanent Marker",
      "fontWeight": 400,
      "color": "#ffffff",
      "textShadow": "0 0.3px 1.2px rgba(0,0,0,0.6)",
      "textStroke": "1px #0a0a0f"
    },
    "active": {
      "color": "#ff2d9a"
    }
  },
  {
    "id": "pop-art",
    "label": "Pop Art",
    "description": "Pink boxes",
    "category": "Fun",
    "sample": "OH WOW",
    "activeIndex": 0,
    "base": {
      "fontFamily": "Poppins",
      "fontWeight": 900,
      "textTransform": "uppercase",
      "color": "#ffffff",
      "textShadow": "0 0.5px 1.4px rgba(0,0,0,0.7)",
      "textStroke": "1px #0a0a0f",
      "lineHeight": 1.1
    },
    "active": {
      "color": "#ffffff",
      "background": "#ff2d9a",
      "borderRadius": "0.24em",
      "padding": "0 0.16em"
    }
  },
  {
    "id": "bubble",
    "label": "Bubble",
    "description": "Bouncy and round",
    "category": "Fun",
    "sample": "yay we did it",
    "activeIndex": 1,
    "base": {
      "fontFamily": "Poppins",
      "fontWeight": 800,
      "color": "#ffffff",
      "textShadow": "0 0.3px 1.2px rgba(0,0,0,0.5)",
      "textStroke": "1px #0b3b5c"
    },
    "active": {
      "color": "#22d3ee",
      "scale": 1.16
    }
  },
  {
    "id": "comic",
    "label": "Comic",
    "description": "Shaky and loud",
    "category": "Fun",
    "sample": "KAPOW!",
    "activeIndex": 0,
    "base": {
      "fontFamily": "Permanent Marker",
      "fontWeight": 400,
      "textTransform": "uppercase",
      "color": "#ffffff",
      "textShadow": "0 0.5px 1.4px rgba(0,0,0,0.7)",
      "textStroke": "1px #0a0a0f",
      "lineHeight": 1.1
    },
    "active": {
      "color": "#ffd60a"
    }
  },
  {
    "id": "confetti",
    "label": "Confetti",
    "description": "Words drift up",
    "category": "Fun",
    "sample": "one more thing",
    "activeIndex": 1,
    "base": {
      "fontFamily": "Montserrat",
      "fontWeight": 900,
      "color": "#ffffff",
      "textShadow": "0 0.3px 1.2px rgba(0,0,0,0.6)",
      "textStroke": "1px #0a0a0f"
    },
    "active": {
      "color": "#a855f7",
      "scale": 1.16
    }
  },
  {
    "id": "retro",
    "label": "Retro",
    "description": "Sunset arcade",
    "category": "Fun",
    "sample": "GAME ON",
    "activeIndex": 0,
    "base": {
      "fontFamily": "Bebas Neue",
      "fontWeight": 400,
      "letterSpacing": "0.02em",
      "textTransform": "uppercase",
      "color": "#fff3c4",
      "textStroke": "1px #0a0a0f",
      "lineHeight": 1.1
    },
    "active": {
      "color": "#ff2d9a"
    }
  },
  {
    "id": "paper-ii",
    "label": "Paper II",
    "description": "Typewriter story",
    "category": "Minimal",
    "sample": "Here is the part",
    "activeIndex": 1,
    "base": {
      "fontFamily": "Roboto Mono",
      "fontWeight": 500,
      "letterSpacing": "-0.002em",
      "color": "#f5f1e8",
      "lineHeight": 1.45
    },
    "active": {
      "color": "#f5b301"
    }
  },
  {
    "id": "mono",
    "label": "Mono",
    "description": "Code-clean",
    "category": "Minimal",
    "sample": "ship it",
    "activeIndex": 0,
    "base": {
      "fontFamily": "Roboto Mono",
      "fontWeight": 700,
      "color": "#ffffff",
      "textShadow": "0 0.3px 1.2px rgba(0,0,0,0.6)",
      "textStroke": "1px #0a0a0f"
    },
    "active": {
      "color": "#00e676"
    }
  },
  {
    "id": "ghost",
    "label": "Ghost",
    "description": "Quiet fade",
    "category": "Minimal",
    "sample": "a gentle note",
    "activeIndex": 1,
    "base": {
      "fontFamily": "Plus Jakarta Sans",
      "fontWeight": 600,
      "color": "#ffffff",
      "textShadow": "0 0.3px 2px rgba(0,0,0,0.55)"
    },
    "active": {
      "color": "#8b5cf6"
    }
  },
  {
    "id": "underline",
    "label": "Underline",
    "description": "A moving rule",
    "category": "Minimal",
    "sample": "follow the line",
    "activeIndex": 1,
    "base": {
      "fontFamily": "Plus Jakarta Sans",
      "fontWeight": 800,
      "color": "#ffffff",
      "textShadow": "0 0.3px 1.2px rgba(0,0,0,0.6)",
      "textStroke": "1px #0a0a0f"
    },
    "active": {
      "color": "#ffd60a",
      "textDecoration": "underline"
    }
  },
  {
    "id": "subtitle",
    "label": "Subtitle",
    "description": "Like a film",
    "category": "Minimal",
    "sample": "just the words",
    "activeIndex": 1,
    "base": {
      "fontFamily": "DM Sans",
      "fontWeight": 700,
      "color": "#ffffff",
      "textShadow": "0 0.2px 1px rgba(0,0,0,0.9)",
      "textStroke": "1px #0a0a0f"
    },
    "active": {
      "color": "#8b5cf6"
    }
  },
  {
    "id": "tiny",
    "label": "Tiny",
    "description": "Out of the way",
    "category": "Minimal",
    "sample": "small and tidy",
    "activeIndex": 1,
    "base": {
      "fontFamily": "Plus Jakarta Sans",
      "fontWeight": 700,
      "letterSpacing": "0.004em",
      "color": "#ffffff"
    },
    "active": {
      "color": "#8b5cf6"
    }
  },
  {
    "id": "highlighter",
    "label": "Highlighter",
    "description": "Marker accent, yellow box",
    "category": "Dynamic",
    "sample": "this changes everything",
    "activeIndex": 1,
    "base": {
      "fontFamily": "Plus Jakarta Sans",
      "fontWeight": 900,
      "color": "#ffffff",
      "textShadow": "0 0.5px 1.4px rgba(0,0,0,0.7)",
      "textStroke": "1px #0a0a0f",
      "lineHeight": 1.1
    },
    "active": {
      "fontFamily": "Permanent Marker",
      "color": "#0a0a0f",
      "background": "#ffd60a",
      "borderRadius": "0.24em",
      "padding": "0 0.16em"
    }
  },
  {
    "id": "signature",
    "label": "Signature",
    "description": "Script accent word",
    "category": "Dynamic",
    "sample": "just like this",
    "activeIndex": 1,
    "base": {
      "fontFamily": "Montserrat",
      "fontWeight": 700,
      "color": "#ffffff",
      "textShadow": "0 0.5px 1.4px rgba(0,0,0,0.7)",
      "textStroke": "1px #0a0a0f",
      "lineHeight": 1.1
    },
    "active": {
      "fontFamily": "Dancing Script",
      "color": "#ffffff",
      "scale": 1.16
    }
  },
  {
    "id": "notebook",
    "label": "Notebook",
    "description": "Felt-tip accent",
    "category": "Dynamic",
    "sample": "remember that part",
    "activeIndex": 1,
    "base": {
      "fontFamily": "Nunito",
      "fontWeight": 900,
      "color": "#ffffff",
      "textShadow": "0 0.5px 1.4px rgba(0,0,0,0.7)",
      "textStroke": "1px #0a0a0f",
      "lineHeight": 1.1
    },
    "active": {
      "fontFamily": "Gloria Hallelujah",
      "color": "#0a0a0f",
      "background": "#c9f31d",
      "borderRadius": "0.24em",
      "padding": "0 0.16em"
    }
  },
  {
    "id": "poster",
    "label": "Poster",
    "description": "Condensed shout",
    "category": "Dynamic",
    "sample": "THREE SECRETS NOBODY SHARES",
    "activeIndex": 1,
    "base": {
      "fontFamily": "Barlow Condensed",
      "fontWeight": 800,
      "letterSpacing": "0.003em",
      "textTransform": "uppercase",
      "color": "#ffffff",
      "textShadow": "0 0.5px 1.4px rgba(0,0,0,0.7)",
      "textStroke": "1px #0a0a0f",
      "lineHeight": 0.98
    },
    "active": {
      "fontFamily": "Ultra",
      "color": "#ffd60a"
    }
  },
  {
    "id": "broadsheet",
    "label": "Broadsheet",
    "description": "Serif against sans",
    "category": "Dynamic",
    "sample": "it was never simple",
    "activeIndex": 1,
    "base": {
      "fontFamily": "Work Sans",
      "fontWeight": 600,
      "color": "#ffffff",
      "textShadow": "0 0.4px 1.8px rgba(0,0,0,0.7)",
      "lineHeight": 1.1
    },
    "active": {
      "fontFamily": "DM Serif Display",
      "color": "#ffffff",
      "scale": 1.16
    }
  },
  {
    "id": "sticker",
    "label": "Sticker",
    "description": "Fat round accent",
    "category": "Dynamic",
    "sample": "anyone can do it",
    "activeIndex": 1,
    "base": {
      "fontFamily": "Baloo 2",
      "fontWeight": 800,
      "color": "#ffffff",
      "textShadow": "0 0.5px 1.4px rgba(0,0,0,0.7)",
      "textStroke": "1px #0a0a0f",
      "lineHeight": 1.1
    },
    "active": {
      "fontFamily": "Titan One",
      "color": "#0a0a0f",
      "background": "#22d3ee",
      "borderRadius": "0.24em",
      "padding": "0 0.16em"
    }
  },
  {
    "id": "voltage",
    "label": "Voltage",
    "description": "Electric lime hero",
    "category": "Dynamic",
    "sample": "this is different",
    "activeIndex": 1,
    "base": {
      "fontFamily": "Plus Jakarta Sans",
      "fontWeight": 800,
      "color": "#ffffff",
      "textShadow": "0 0.5px 1.2px rgba(0,0,0,0.5)"
    },
    "active": {
      "fontFamily": "Anton",
      "fontWeight": 400,
      "scale": 1.18,
      "color": "#e6ff7a",
      "backgroundImage": "linear-gradient(180deg, #e6ff7a 0%, #c9f31d 100%)",
      "filter": "drop-shadow(0 2px 3px rgba(0,0,0,0.55))"
    }
  },
  {
    "id": "crimson",
    "label": "Crimson",
    "description": "Deep red display",
    "category": "Dynamic",
    "sample": "this super simple",
    "activeIndex": 1,
    "base": {
      "fontFamily": "Plus Jakarta Sans",
      "fontWeight": 800,
      "color": "#ffffff",
      "textShadow": "0 0.5px 1.2px rgba(0,0,0,0.5)"
    },
    "active": {
      "fontFamily": "Playfair Display",
      "fontWeight": 800,
      "fontStyle": "italic",
      "scale": 1.18,
      "color": "#ff4d4d",
      "backgroundImage": "linear-gradient(180deg, #ff4d4d 0%, #c81e3c 100%)",
      "filter": "drop-shadow(0 2px 3px rgba(0,0,0,0.55))"
    }
  },
  {
    "id": "daylight",
    "label": "Daylight",
    "description": "Pale blue hero",
    "category": "Dynamic",
    "sample": "before you make it",
    "activeIndex": 1,
    "base": {
      "fontFamily": "Plus Jakarta Sans",
      "fontWeight": 800,
      "color": "#eaf4ff",
      "textShadow": "0 0.5px 1.2px rgba(0,0,0,0.5)"
    },
    "active": {
      "fontFamily": "Montserrat",
      "fontWeight": 900,
      "fontStyle": "italic",
      "scale": 1.18,
      "color": "#ffffff",
      "backgroundImage": "linear-gradient(180deg, #ffffff 0%, #cfe8ff 100%)",
      "filter": "drop-shadow(0 2px 3px rgba(0,0,0,0.55))"
    }
  },
  {
    "id": "amber",
    "label": "Amber",
    "description": "Warm poster hero",
    "category": "Dynamic",
    "sample": "one swipe and done",
    "activeIndex": 1,
    "base": {
      "fontFamily": "Plus Jakarta Sans",
      "fontWeight": 800,
      "color": "#ffffff",
      "textShadow": "0 0.5px 1.2px rgba(0,0,0,0.5)"
    },
    "active": {
      "fontFamily": "Anton",
      "fontWeight": 400,
      "scale": 1.18,
      "color": "#ffd60a",
      "backgroundImage": "linear-gradient(180deg, #ffd60a 0%, #ff9f0a 100%)",
      "filter": "drop-shadow(0 2px 3px rgba(0,0,0,0.55))"
    }
  },
  {
    "id": "hindi-bold",
    "label": "Hindi Bold",
    "description": "Devanagari safe",
    "category": "Dynamic",
    "sample": "सच यही है",
    "activeIndex": 1,
    "base": {
      "fontFamily": "Mukta",
      "fontWeight": 800,
      "color": "#ffffff",
      "textShadow": "0 0.5px 1.4px rgba(0,0,0,0.7)",
      "textStroke": "1px #0a0a0f",
      "lineHeight": 1.3
    },
    "active": {
      "color": "#0a0a0f",
      "background": "#ffd60a",
      "borderRadius": "0.24em",
      "padding": "0 0.16em"
    }
  },
  {
    "id": "hindi-clean",
    "label": "Hindi Clean",
    "description": "Devanagari subtitle",
    "category": "Dynamic",
    "sample": "आज से शुरू",
    "activeIndex": 1,
    "base": {
      "fontFamily": "Noto Sans Devanagari",
      "fontWeight": 700,
      "color": "#ffffff",
      "textShadow": "0 0.35px 1.3px rgba(0,0,0,0.7)",
      "textStroke": "1px #000000",
      "lineHeight": 1.35
    },
    "active": {
      "color": "#c9f31d"
    }
  },
  {
    "id": "hindi-marker",
    "label": "Hindi Marker",
    "description": "Handwritten Devanagari",
    "category": "Dynamic",
    "sample": "कमाल की बात",
    "activeIndex": 1,
    "base": {
      "fontFamily": "Kalam",
      "fontWeight": 700,
      "color": "#ffffff",
      "textShadow": "0 0.5px 1.4px rgba(0,0,0,0.7)",
      "textStroke": "1px #0a0a0f",
      "lineHeight": 1.32
    },
    "active": {
      "color": "#ffffff",
      "background": "#ff2d9a",
      "borderRadius": "0.24em",
      "padding": "0 0.16em"
    }
  },
  {
    "id": "duo",
    "label": "Duo",
    "description": "Weight jump, one family",
    "category": "Dynamic",
    "sample": "feeling is the reward",
    "activeIndex": 1,
    "base": {
      "fontFamily": "Figtree",
      "fontWeight": 700,
      "color": "#ffffff",
      "textShadow": "0 0.5px 1.6px rgba(0,0,0,0.7)",
      "lineHeight": 1.1
    },
    "active": {
      "color": "#ffffff",
      "scale": 1.16
    }
  },
  {
    "id": "quiet",
    "label": "Quiet",
    "description": "Italic serif aside",
    "category": "Dynamic",
    "sample": "music was not the plan",
    "activeIndex": 1,
    "base": {
      "fontFamily": "Playfair Display",
      "fontWeight": 600,
      "color": "#ffffff",
      "textShadow": "0 0.35px 1.8px rgba(0,0,0,0.7)",
      "lineHeight": 1.1
    },
    "active": {
      "fontFamily": "Cormorant Garamond",
      "color": "#ffffff",
      "scale": 1.16
    }
  },
  {
    "id": "tape",
    "label": "Tape",
    "description": "Pink label box",
    "category": "Dynamic",
    "sample": "we do not care",
    "activeIndex": 1,
    "base": {
      "fontFamily": "Rubik",
      "fontWeight": 900,
      "color": "#ffffff",
      "textShadow": "0 0.5px 1.4px rgba(0,0,0,0.7)",
      "textStroke": "1px #0a0a0f",
      "lineHeight": 1.1
    },
    "active": {
      "color": "#ffffff",
      "background": "#ff2d9a",
      "borderRadius": "0.24em",
      "padding": "0 0.16em"
    }
  },
  {
    "id": "script-first",
    "label": "Script First",
    "description": "Script body, block accent",
    "category": "Dynamic",
    "sample": "bought the whole thing",
    "activeIndex": 1,
    "base": {
      "fontFamily": "Pacifico",
      "fontWeight": 400,
      "color": "#ffffff",
      "textShadow": "0 0.5px 1.4px rgba(0,0,0,0.7)",
      "textStroke": "1px #0a0a0f",
      "lineHeight": 1.25
    },
    "active": {
      "fontFamily": "Anton",
      "color": "#ffd60a"
    }
  },
  {
    "id": "arcade",
    "label": "Arcade",
    "description": "Blocky, underlined",
    "category": "Dynamic",
    "sample": "PRESS START NOW",
    "activeIndex": 1,
    "base": {
      "fontFamily": "Bungee",
      "fontWeight": 400,
      "letterSpacing": "0.003em",
      "textTransform": "uppercase",
      "color": "#ffffff",
      "textShadow": "0 0.5px 1.4px rgba(0,0,0,0.7)",
      "textStroke": "1px #0a0a0f",
      "lineHeight": 1.1
    },
    "active": {
      "color": "#22d3ee",
      "textDecoration": "underline"
    }
  },
  {
    "id": "terminal",
    "label": "Terminal",
    "description": "Mono, cyan cursor",
    "category": "Dynamic",
    "sample": "SHIP IT ANYWAY",
    "activeIndex": 1,
    "base": {
      "fontFamily": "JetBrains Mono",
      "fontWeight": 800,
      "letterSpacing": "0.006em",
      "textTransform": "uppercase",
      "color": "#ffffff",
      "textShadow": "0 0.5px 1.4px rgba(0,0,0,0.7)",
      "textStroke": "1px #0a0a0f",
      "lineHeight": 1.1
    },
    "active": {
      "color": "#0a0a0f",
      "background": "#22d3ee",
      "borderRadius": "0.24em",
      "padding": "0 0.16em"
    }
  },
  {
    "id": "blaze",
    "label": "Blaze",
    "description": "Anton + Plus Jakarta Sans",
    "category": "Viral",
    "sample": "Watch till the end",
    "activeIndex": 1,
    "base": {
      "fontFamily": "Plus Jakarta Sans",
      "fontWeight": 800,
      "textTransform": "uppercase",
      "color": "#ffffff",
      "textShadow": "0 0.5px 1.4px rgba(0,0,0,0.7)",
      "textStroke": "1px #0a0a0f"
    },
    "active": {
      "fontFamily": "Anton",
      "fontWeight": 700,
      "color": "#fff59d",
      "backgroundImage": "linear-gradient(180deg, #fff59d 0%, #ff9100 100%)",
      "filter": "drop-shadow(0 2px 3px rgba(0,0,0,0.55))",
      "scale": 1.16
    }
  },
  {
    "id": "gilded",
    "label": "Gilded",
    "description": "Bodoni Moda + Montserrat",
    "category": "Luxury",
    "sample": "Worth every penny",
    "activeIndex": 1,
    "base": {
      "fontFamily": "Montserrat",
      "fontWeight": 800,
      "letterSpacing": "0.015em",
      "color": "#fffaf0",
      "textShadow": "0 0.5px 1.2px rgba(0,0,0,0.5)"
    },
    "active": {
      "fontFamily": "Bodoni Moda",
      "fontWeight": 700,
      "color": "#fff6d8",
      "backgroundImage": "linear-gradient(180deg, #fff6d8 0%, #d4a017 100%)",
      "filter": "drop-shadow(0 2px 3px rgba(0,0,0,0.55))",
      "scale": 1.16
    }
  },
  {
    "id": "blossom",
    "label": "Blossom",
    "description": "Playfair Display + Poppins",
    "category": "Aesthetic",
    "sample": "Romanticise your life",
    "activeIndex": 1,
    "base": {
      "fontFamily": "Poppins",
      "fontWeight": 800,
      "color": "#fff7fa",
      "textShadow": "0 0.5px 1.2px rgba(0,0,0,0.5)"
    },
    "active": {
      "fontFamily": "Playfair Display",
      "fontWeight": 700,
      "color": "#ffe6ee",
      "backgroundImage": "linear-gradient(180deg, #ffe6ee 0%, #f78fb3 100%)",
      "filter": "drop-shadow(0 2px 3px rgba(0,0,0,0.55))",
      "scale": 1.16
    }
  },
  {
    "id": "limelight",
    "label": "Limelight",
    "description": "DM Serif Display + Plus Jakarta Sans",
    "category": "Cinematic",
    "sample": "And then everything changed",
    "activeIndex": 1,
    "base": {
      "fontFamily": "Plus Jakarta Sans",
      "fontWeight": 800,
      "color": "#ffffff",
      "textShadow": "0 0.5px 2px rgba(0,0,0,0.7)",
      "textStroke": "1px #0a0a0f"
    },
    "active": {
      "fontFamily": "DM Serif Display",
      "fontWeight": 700,
      "color": "#ffffff",
      "backgroundImage": "linear-gradient(180deg, #ffffff 0%, #ffe082 100%)",
      "filter": "drop-shadow(0 2px 3px rgba(0,0,0,0.55))",
      "scale": 1.16
    }
  },
  {
    "id": "wavy",
    "label": "Wavy",
    "description": "Space Grotesk + Manrope",
    "category": "Creative",
    "sample": "not me crying again",
    "activeIndex": 1,
    "base": {
      "fontFamily": "Manrope",
      "fontWeight": 800,
      "color": "#ffffff",
      "textShadow": "0 0.5px 1.2px rgba(0,0,0,0.5)"
    },
    "active": {
      "fontFamily": "Space Grotesk",
      "fontWeight": 700,
      "color": "#e9fbe5",
      "backgroundImage": "linear-gradient(180deg, #e9fbe5 0%, #76ff03 100%)",
      "filter": "drop-shadow(0 2px 3px rgba(0,0,0,0.55))",
      "scale": 1.16
    }
  },
  {
    "id": "pure",
    "label": "Pure",
    "description": "Plus Jakarta Sans + DM Sans",
    "category": "Aesthetic",
    "sample": "Do less, better",
    "activeIndex": 1,
    "base": {
      "fontFamily": "DM Sans",
      "fontWeight": 800,
      "letterSpacing": "0.01em",
      "color": "#ffffff",
      "textShadow": "0 0.5px 1.2px rgba(0,0,0,0.5)"
    },
    "active": {
      "fontFamily": "Plus Jakarta Sans",
      "fontWeight": 700,
      "color": "#ffffff",
      "backgroundImage": "linear-gradient(180deg, #ffffff 0%, #d6d3d1 100%)",
      "filter": "drop-shadow(0 2px 3px rgba(0,0,0,0.55))",
      "scale": 1.16
    }
  },
  {
    "id": "runway",
    "label": "Runway",
    "description": "Cormorant Garamond + Montserrat",
    "category": "Luxury",
    "sample": "Own the runway",
    "activeIndex": 1,
    "base": {
      "fontFamily": "Montserrat",
      "fontWeight": 800,
      "letterSpacing": "0.02em",
      "color": "#fff6f8",
      "textShadow": "0 0.5px 1.2px rgba(0,0,0,0.5)"
    },
    "active": {
      "fontFamily": "Cormorant Garamond",
      "fontWeight": 700,
      "color": "#f8e1e7",
      "backgroundImage": "linear-gradient(180deg, #f8e1e7 0%, #c2185b 100%)",
      "filter": "drop-shadow(0 2px 3px rgba(0,0,0,0.55))",
      "scale": 1.16
    }
  },
  {
    "id": "candy",
    "label": "Candy",
    "description": "Fredoka + Nunito Sans",
    "category": "Creative",
    "sample": "Sugar rush mode",
    "activeIndex": 1,
    "base": {
      "fontFamily": "Nunito Sans",
      "fontWeight": 800,
      "color": "#f5fcff",
      "textShadow": "0 0.5px 1.2px rgba(0,0,0,0.5)",
      "textStroke": "1px #063a52"
    },
    "active": {
      "fontFamily": "Fredoka",
      "fontWeight": 700,
      "color": "#e3f9ff",
      "backgroundImage": "linear-gradient(180deg, #e3f9ff 0%, #4fc3f7 100%)",
      "filter": "drop-shadow(0 2px 3px rgba(0,0,0,0.55))",
      "scale": 1.16
    }
  },
  {
    "id": "asphalt",
    "label": "Asphalt",
    "description": "Bebas Neue + Oswald",
    "category": "Viral",
    "sample": "Hard work pays",
    "activeIndex": 1,
    "base": {
      "fontFamily": "Oswald",
      "fontWeight": 800,
      "textTransform": "uppercase",
      "color": "#ffffff",
      "textShadow": "0 0.5px 1.4px rgba(0,0,0,0.75)"
    },
    "active": {
      "fontFamily": "Bebas Neue",
      "fontWeight": 700,
      "color": "#ffe57f",
      "backgroundImage": "linear-gradient(180deg, #ffe57f 0%, #ffab00 100%)",
      "filter": "drop-shadow(0 2px 3px rgba(0,0,0,0.55))",
      "scale": 1.16
    }
  },
  {
    "id": "prism",
    "label": "Prism",
    "description": "Syne + DM Sans",
    "category": "Creative",
    "sample": "Colour outside the lines",
    "activeIndex": 1,
    "base": {
      "fontFamily": "DM Sans",
      "fontWeight": 800,
      "color": "#ffffff",
      "textShadow": "0 0.5px 1.2px rgba(0,0,0,0.5)"
    },
    "active": {
      "fontFamily": "Syne",
      "fontWeight": 700,
      "color": "#b3e5fc",
      "backgroundImage": "linear-gradient(180deg, #b3e5fc 0%, #7c4dff 100%)",
      "filter": "drop-shadow(0 2px 3px rgba(0,0,0,0.55))",
      "scale": 1.16
    }
  },
  {
    "id": "groove",
    "label": "Groove",
    "description": "Righteous + Poppins",
    "category": "Cinematic",
    "sample": "Stay groovy baby",
    "activeIndex": 1,
    "base": {
      "fontFamily": "Poppins",
      "fontWeight": 800,
      "color": "#fff4d6",
      "textShadow": "0 0.9px 0px rgba(59,29,10,0.85)"
    },
    "active": {
      "fontFamily": "Righteous",
      "fontWeight": 700,
      "color": "#ffecb3",
      "backgroundImage": "linear-gradient(180deg, #ffecb3 0%, #ff5722 100%)",
      "filter": "drop-shadow(0 2px 3px rgba(0,0,0,0.55))",
      "scale": 1.16
    }
  },
  {
    "id": "valentine",
    "label": "Valentine",
    "description": "Great Vibes + Montserrat",
    "category": "Creative",
    "sample": "You and me forever",
    "activeIndex": 1,
    "base": {
      "fontFamily": "Montserrat",
      "fontWeight": 800,
      "color": "#fff6f9",
      "textShadow": "0 0.5px 1.2px rgba(0,0,0,0.5)"
    },
    "active": {
      "fontFamily": "Great Vibes",
      "fontWeight": 700,
      "color": "#ffe3ea",
      "backgroundImage": "linear-gradient(180deg, #ffe3ea 0%, #e91e63 100%)",
      "filter": "drop-shadow(0 2px 3px rgba(0,0,0,0.55))",
      "scale": 1.16
    }
  },
  {
    "id": "grind",
    "label": "Grind",
    "description": "League Spartan + Plus Jakarta Sans",
    "category": "Viral",
    "sample": "Discipline beats talent",
    "activeIndex": 1,
    "base": {
      "fontFamily": "Plus Jakarta Sans",
      "fontWeight": 800,
      "textTransform": "uppercase",
      "color": "#ffffff",
      "textShadow": "0 0.5px 1.4px rgba(0,0,0,0.7)",
      "textStroke": "1px #001a0c"
    },
    "active": {
      "fontFamily": "League Spartan",
      "fontWeight": 700,
      "color": "#ffffff",
      "backgroundImage": "linear-gradient(180deg, #ffffff 0%, #00e676 100%)",
      "filter": "drop-shadow(0 2px 3px rgba(0,0,0,0.55))",
      "scale": 1.16
    }
  },
  {
    "id": "trailer",
    "label": "Trailer",
    "description": "Bebas Neue + Lora",
    "category": "Cinematic",
    "sample": "In a world",
    "activeIndex": 1,
    "base": {
      "fontFamily": "Lora",
      "fontWeight": 800,
      "letterSpacing": "0.03em",
      "textTransform": "uppercase",
      "color": "#ffffff",
      "textShadow": "0 0.5px 2px rgba(0,0,0,0.7)",
      "textStroke": "1px #1a1200"
    },
    "active": {
      "fontFamily": "Bebas Neue",
      "fontWeight": 700,
      "color": "#fff8e1",
      "backgroundImage": "linear-gradient(180deg, #fff8e1 0%, #ffc107 100%)",
      "filter": "drop-shadow(0 2px 3px rgba(0,0,0,0.55))",
      "scale": 1.16
    }
  },
  {
    "id": "grace",
    "label": "Grace",
    "description": "Prata + Manrope",
    "category": "Aesthetic",
    "sample": "Grace under pressure",
    "activeIndex": 1,
    "base": {
      "fontFamily": "Manrope",
      "fontWeight": 800,
      "color": "#f8faff",
      "textShadow": "0 0.5px 1.2px rgba(0,0,0,0.5)"
    },
    "active": {
      "fontFamily": "Prata",
      "fontWeight": 700,
      "color": "#f3f6ff",
      "backgroundImage": "linear-gradient(180deg, #f3f6ff 0%, #8fa3d9 100%)",
      "filter": "drop-shadow(0 2px 3px rgba(0,0,0,0.55))",
      "scale": 1.16
    }
  },
  {
    "id": "knockout",
    "label": "Knockout",
    "description": "Anton",
    "category": "Viral",
    "sample": "You get what you give",
    "activeIndex": 1,
    "base": {
      "fontFamily": "Anton",
      "fontWeight": 800,
      "textTransform": "uppercase",
      "color": "#ffffff",
      "textShadow": "0 0.5px 1.4px rgba(0,0,0,0.7)"
    },
    "active": {
      "fontFamily": "Anton",
      "fontWeight": 700,
      "color": "#ffffff",
      "backgroundImage": "linear-gradient(180deg, #ffffff 0%, #ffffff 100%)",
      "filter": "drop-shadow(0 2px 3px rgba(0,0,0,0.55))",
      "scale": 1.16
    }
  },
  {
    "id": "skyline",
    "label": "Skyline",
    "description": "Archivo Black + Plus Jakarta Sans",
    "category": "Cinematic",
    "sample": "Think bigger strategy",
    "activeIndex": 1,
    "base": {
      "fontFamily": "Plus Jakarta Sans",
      "fontWeight": 800,
      "textTransform": "uppercase",
      "color": "#ffffff",
      "textShadow": "0 0.5px 2px rgba(0,0,0,0.7)",
      "textStroke": "1px #0b2a4a"
    },
    "active": {
      "fontFamily": "Archivo Black",
      "fontWeight": 700,
      "color": "#ffffff",
      "backgroundImage": "linear-gradient(180deg, #ffffff 0%, #4fc3f7 100%)",
      "filter": "drop-shadow(0 2px 3px rgba(0,0,0,0.55))",
      "scale": 1.16
    }
  },
  {
    "id": "grit",
    "label": "Grit",
    "description": "Anton + Plus Jakarta Sans",
    "category": "Viral",
    "sample": "Love what you do",
    "activeIndex": 1,
    "base": {
      "fontFamily": "Plus Jakarta Sans",
      "fontWeight": 800,
      "textTransform": "uppercase",
      "color": "#fffbe6",
      "textShadow": "0 0.5px 1.4px rgba(0,0,0,0.75)",
      "textStroke": "1px #1a1400"
    },
    "active": {
      "fontFamily": "Anton",
      "fontWeight": 700,
      "color": "#f7d84a",
      "backgroundImage": "linear-gradient(180deg, #f7d84a 0%, #f7d84a 100%)",
      "filter": "drop-shadow(0 2px 3px rgba(0,0,0,0.55))",
      "scale": 1.16
    }
  },
  {
    "id": "slam-viral",
    "label": "Slam (Viral)",
    "description": "Anton",
    "category": "Viral",
    "sample": "Discipline beats luck",
    "activeIndex": 1,
    "base": {
      "fontFamily": "Anton",
      "fontWeight": 800,
      "textTransform": "uppercase",
      "color": "#fff6c2",
      "textShadow": "0 0.5px 1.4px rgba(0,0,0,0.7)"
    },
    "active": {
      "fontFamily": "Anton",
      "fontWeight": 700,
      "color": "#fff6c2",
      "backgroundImage": "linear-gradient(180deg, #fff6c2 0%, #fff6c2 100%)",
      "filter": "drop-shadow(0 2px 3px rgba(0,0,0,0.55))",
      "scale": 1.16
    }
  },
  {
    "id": "sunset",
    "label": "Sunset",
    "description": "Archivo Black + Poppins",
    "category": "Viral",
    "sample": "Finally going dynamic",
    "activeIndex": 1,
    "base": {
      "fontFamily": "Poppins",
      "fontWeight": 800,
      "textTransform": "uppercase",
      "color": "#ffffff",
      "textShadow": "0 0.5px 1.4px rgba(0,0,0,0.7)",
      "textStroke": "1px #3a1400"
    },
    "active": {
      "fontFamily": "Archivo Black",
      "fontWeight": 700,
      "color": "#ffe57f",
      "backgroundImage": "linear-gradient(180deg, #ffe57f 0%, #ff6d00 100%)",
      "filter": "drop-shadow(0 2px 3px rgba(0,0,0,0.55))",
      "scale": 1.16
    }
  },
  {
    "id": "love-notes",
    "label": "Love Notes",
    "description": "Great Vibes + Playfair Display",
    "category": "Aesthetic",
    "sample": "Fonts on edits you love",
    "activeIndex": 1,
    "base": {
      "fontFamily": "Playfair Display",
      "fontWeight": 800,
      "color": "#fff1d2",
      "textShadow": "0 0.5px 2.2px rgba(0,0,0,0.55)"
    },
    "active": {
      "fontFamily": "Great Vibes",
      "fontWeight": 700,
      "color": "#f3c4ff",
      "backgroundImage": "linear-gradient(180deg, #f3c4ff 0%, #d98cff 100%)",
      "filter": "drop-shadow(0 2px 3px rgba(0,0,0,0.55))",
      "scale": 1.16
    }
  },
  {
    "id": "font-list",
    "label": "Font List",
    "description": "DM Serif Display + Great Vibes",
    "category": "Aesthetic",
    "sample": "Here is my fonts list",
    "activeIndex": 1,
    "base": {
      "fontFamily": "Great Vibes",
      "fontWeight": 800,
      "color": "#ffffff",
      "textShadow": "0 0.5px 2.2px rgba(0,0,0,0.55)"
    },
    "active": {
      "fontFamily": "DM Serif Display",
      "fontWeight": 700,
      "color": "#fff3dc",
      "backgroundImage": "linear-gradient(180deg, #fff3dc 0%, #f6dfb4 100%)",
      "filter": "drop-shadow(0 2px 3px rgba(0,0,0,0.55))",
      "scale": 1.16
    }
  },
  {
    "id": "stop-scroll",
    "label": "Stop Scroll",
    "description": "Montserrat",
    "category": "Viral",
    "sample": "Stop scrolling right now",
    "activeIndex": 1,
    "base": {
      "fontFamily": "Montserrat",
      "fontWeight": 900,
      "letterSpacing": "-0.005em",
      "textTransform": "uppercase",
      "color": "#ffffff",
      "textShadow": "0 0.5px 2.2px rgba(0,0,0,0.55)",
      "lineHeight": 0.95
    },
    "active": {
      "fontFamily": "Montserrat",
      "fontWeight": 900,
      "color": "#ff3b30",
      "backgroundImage": "linear-gradient(180deg, #ff3b30 0%, #ff3b30 100%)",
      "filter": "drop-shadow(0 2px 3px rgba(0,0,0,0.55))",
      "scale": 1.16
    }
  }
];
