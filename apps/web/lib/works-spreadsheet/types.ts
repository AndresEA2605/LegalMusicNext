export type WorkImportStatus = "borrador" | "en_proceso" | "lanzada" | "archivada";

export type WorkImportField =
  | "title"
  | "alternative_title"
  | "status"
  | "work_type"
  | "genre"
  | "release_date"
  | "language"
  | "isrc"
  | "iswc"
  | "audio_drive_url"
  | "audio_drive_url_alt"
  | "artist_participants"
  | "producers"
  | "description"
  | "notes";

export type WorkColumnMapping = Record<WorkImportField, string | null>;

export type WorkImportRow = {
  rowNumber: number;
  title: string;
  alternative_title: string | null;
  status: WorkImportStatus;
  raw_status: string | null;
  work_type: string | null;
  genre: string | null;
  release_date: string | null;
  language: string | null;
  isrc: string | null;
  iswc: string | null;
  audio_drive_url: string | null;
  participants_text: string | null;
  producers_text: string | null;
  description: string | null;
  notes: string | null;
};

export type WorkImportRowError = {
  rowNumber: number;
  title: string;
  message: string;
};

export type WorkImportBuildResult = {
  items: WorkImportRow[];
  errors: WorkImportRowError[];
  skippedBlankRows: number;
};

export type WorkImportFieldSpec = {
  field: WorkImportField;
  label: string;
  required?: boolean;
  hint: string;
  aliases: string[];
};

export type WorkPersonType = "individual" | "band" | "company" | "other";

export type WorkPersonCandidate = {
  key: string;
  displayName: string;
  personType: WorkPersonType;
  roles: string[];
  trackCount: number;
  isArtist: boolean;
  isProducer: boolean;
};

export type WorkCreditLink = {
  key: string;
  displayName: string;
  roles: string[];
};

export const workImportMaxRows = 500;
export const workImportMaxFileBytes = 5 * 1024 * 1024;

export const workImportFieldSpecs: WorkImportFieldSpec[] = [
  {
    field: "title",
    label: "Título",
    required: true,
    hint: "Obligatorio. Nombre principal de la obra o canción.",
    aliases: [
      "titulo",
      "title",
      "nombre",
      "nombre de la obra",
      "titulo de la obra",
      "titulo de la cancion",
      "titulo cancion",
      "nombre de la cancion",
      "nombre cancion",
      "obra",
      "cancion",
      "tema",
      "tema musical",
      "track",
      "song",
      "song title",
      "work title",
    ],
  },
  {
    field: "audio_drive_url",
    label: "Link de Google Drive (audio)",
    hint: "Enlace del archivo de audio en Drive para reproducirla.",
    aliases: [
      "audio_drive_url",
      "link drive",
      "link de drive",
      "link de google drive",
      "enlace drive",
      "enlace de drive",
      "url drive",
      "google drive",
      "drive",
      "audio drive",
      "link archivo wav",
      "archivo wav",
      "link wav",
      "link audio",
      "link de audio",
      "enlace audio",
      "url audio",
      "link cancion",
      "enlace cancion",
      "audio url",
      "audio",
      "enlace",
      "link",
      "url",
    ],
  },
  {
    field: "audio_drive_url_alt",
    label: "Link alternativo (MP3 / respaldo)",
    hint: "Opcional. Se usa si la fila no tiene enlace en la columna principal de audio.",
    aliases: [
      "link archivo mp3",
      "archivo mp3",
      "link mp3",
      "mp3",
      "audio alternativo",
      "link alternativo",
      "enlace mp3",
      "enlace alternativo",
      "link 2",
    ],
  },
  {
    field: "alternative_title",
    label: "Título alternativo",
    hint: "Versión, subtítulo o remix (opcional).",
    aliases: [
      "titulo alternativo",
      "alternative title",
      "alternative_title",
      "alt title",
      "subtitulo",
      "subtitle",
      "version",
    ],
  },
  {
    field: "status",
    label: "Estado",
    hint: "Borrador, en proceso, lanzada o archivada (por defecto borrador).",
    aliases: ["estado", "status", "situacion", "state"],
  },
  {
    field: "work_type",
    label: "Tipo de obra",
    hint: "Ej. Sencillo, EP, Álbum, Instrumental, Demo.",
    aliases: [
      "tipo",
      "tipo de obra",
      "work_type",
      "work type",
      "formato",
      "format",
      "tipo lanzamiento",
      "release type",
    ],
  },
  {
    field: "genre",
    label: "Género",
    hint: "Ej. Reguetón, Pop, Rock, Trap latino.",
    aliases: ["genero", "genre", "estilo", "style"],
  },
  {
    field: "release_date",
    label: "Fecha de lanzamiento / creación",
    hint: "Acepta fechas de Excel, AAAA-MM-DD o DD/MM/AAAA.",
    aliases: [
      "fecha de lanzamiento",
      "fecha lanzamiento",
      "release_date",
      "release date",
      "lanzamiento",
      "fecha publicacion",
      "release",
      "fecha de creacion",
      "fecha creacion",
      "fecha",
    ],
  },
  {
    field: "language",
    label: "Idioma",
    hint: "Ej. Español, Inglés.",
    aliases: ["idioma", "language", "lenguaje"],
  },
  {
    field: "isrc",
    label: "ISRC",
    hint: "Código de grabación (hasta 12 caracteres).",
    aliases: ["isrc", "codigo isrc", "isrc code"],
  },
  {
    field: "iswc",
    label: "ISWC",
    hint: "Código de obra musical (ej. T-034.524.680-1).",
    aliases: ["iswc", "codigo iswc", "iswc code"],
  },
  {
    field: "artist_participants",
    label: "Artista / Participantes",
    hint: "Usado para filtrar y verificar que los temas correspondan al artista.",
    aliases: [
      "participantes",
      "artista",
      "artistas",
      "artista productor",
      "colaboradores",
      "interprete",
      "interpretes",
      "participants",
      "artists",
    ],
  },
  {
    field: "producers",
    label: "Productor(es)",
    hint: "También se revisa en la doble verificación por artista.",
    aliases: ["productor", "productor es", "productores", "producer", "producers"],
  },
  {
    field: "description",
    label: "Descripción",
    hint: "Resumen creativo o detalles generales.",
    aliases: ["descripcion", "description", "resumen", "sinopsis", "detalle", "detalles"],
  },
  {
    field: "notes",
    label: "Notas internas",
    hint: "Comentarios visibles solo para tu estudio.",
    aliases: ["notas", "notas internas", "notes", "observaciones", "comentarios", "comment", "comments"],
  },
];
