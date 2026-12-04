/**
 * Deteção de elementos contextuais na fala — usado para desenhar overlays
 * profissionais no vídeo (versículos, citações, números, nomes, etc.).
 */

export type ElementoTipo = "versiculo" | "citacao" | "numero" | "nome" | "local";

export type Elemento = {
  tipo: ElementoTipo;
  texto: string;          // texto a mostrar no ecrã
  referencia?: string;    // ex.: "João 3:16"
  inicio: number;         // segundos no vídeo
  fim: number;
  icone: string;          // sugestão de ícone/emoji
  cor: string;            // cor do destaque
};

// Padrões de livros da Bíblia em português (abreviados e completos).
const LIVROS = [
  "Génesis", "Êxodo", "Levítico", "Números", "Deuteronómio", "Josué", "Juízes", "Rute",
  "1 Samuel", "2 Samuel", "1 Reis", "2 Reis", "1 Crónicas", "2 Crónicas", "Esdras", "Neemias",
  "Ester", "Jó", "Salmos", "Provérbios", "Eclesiastes", "Cânticos", "Isaías", "Jeremias",
  "Lamentações", "Ezequiel", "Daniel", "Oseias", "Joel", "Amós", "Obadias", "Jonas", "Miqueias",
  "Naum", "Habacuque", "Sofonias", "Ageu", "Zacarias", "Malaquias",
  "Mateus", "Marcos", "Lucas", "João", "Atos", "Romanos", "1 Coríntios", "2 Coríntios",
  "Gálatas", "Efésios", "Filipenses", "Colossenses", "1 Tessalonicenses", "2 Tessalonicenses",
  "1 Timóteo", "2 Timóteo", "Tito", "Filemom", "Hebreus", "Tiago", "1 Pedro", "2 Pedro",
  "1 João", "2 João", "3 João", "Judas", "Apocalipse",
];

const LIVRO_RE = new RegExp(
  `\\b(${LIVROS.map((l) => l.replace(/ /g, "\\s+")).join("|")})\\s+(\\d{1,3})\\s*[:.,]\\s*(\\d{1,3})(?:\\s*[-–]\\s*(\\d{1,3}))?`,
  "gi",
);

/** Deteta versículos bíblicos citados na fala. */
function detetarVersiculos(texto: string, inicio: number, fim: number): Elemento[] {
  const encontrados: Elemento[] = [];
  for (const m of texto.matchAll(LIVRO_RE)) {
    const livro = m[1].replace(/\s+/g, " ");
    const cap = m[2];
    const ver = m[3];
    const verFim = m[4];
    const referencia = `${livro} ${cap}:${ver}${verFim ? `-${verFim}` : ""}`;
    encontrados.push({
      tipo: "versiculo",
      texto: referencia,
      referencia,
      inicio,
      fim: Math.min(fim, inicio + 6),
      icone: "📖",
      cor: "#FFD700",
    });
  }
  return encontrados;
}

/** Deteta citações explícitas ("como disse X", "nas palavras de Y"). */
function detetarCitacoes(texto: string, inicio: number, fim: number): Elemento[] {
  const padroes = [
    /\b(?:como disse|nas palavras de|segundo|de acordo com)\s+([A-ZÀ-Ü][\wÀ-ÿ]+(?:\s+[A-ZÀ-Ü][\wÀ-ÿ]+){0,3})/g,
    /\b(?:versículo|passagem|texto)\s+(?:de|em)\s+([A-ZÀ-Ü][\wÀ-ÿ]+)/g,
  ];
  const encontrados: Elemento[] = [];
  for (const re of padroes) {
    for (const m of texto.matchAll(re)) {
      encontrados.push({
        tipo: "citacao",
        texto: m[1],
        inicio,
        fim: Math.min(fim, inicio + 5),
        icone: "💬",
        cor: "#22D3EE",
      });
    }
  }
  return encontrados;
}

/** Deteta números relevantes (percentagens, valores, estatísticas). */
function detetarNumeros(texto: string, inicio: number, fim: number): Elemento[] {
  const re = /\b(\d{1,3}(?:[.,]\d+)?\s*(?:%|por cento|mil|milhões|milhares|Kz|reais|dólares|euros))\b/gi;
  const encontrados: Elemento[] = [];
  for (const m of texto.matchAll(re)) {
    encontrados.push({
      tipo: "numero",
      texto: m[1],
      inicio,
      fim: Math.min(fim, inicio + 4),
      icone: "📊",
      cor: "#34D399",
    });
  }
  return encontrados;
}

/**
 * Analisa a transcrição e devolve elementos a sobrepor no vídeo,
 * com o intervalo de tempo em que devem aparecer.
 */
export function detetarElementos(
  segmentos: { start: number; end: number; text: string }[],
): Elemento[] {
  const elementos: Elemento[] = [];
  for (const seg of segmentos) {
    const texto = seg.text ?? "";
    if (!texto.trim()) continue;
    elementos.push(...detetarVersiculos(texto, seg.start, seg.end));
    elementos.push(...detetarCitacoes(texto, seg.start, seg.end));
    elementos.push(...detetarNumeros(texto, seg.start, seg.end));
  }
  // Remove duplicados por texto+tempo próximo.
  const unicos: Elemento[] = [];
  for (const e of elementos) {
    const dup = unicos.some((u) => u.texto === e.texto && Math.abs(u.inicio - e.inicio) < 2);
    if (!dup) unicos.push(e);
  }
  return unicos.sort((a, b) => a.inicio - b.inicio);
}
