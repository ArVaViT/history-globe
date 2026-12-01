// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see LICENSING.md

/**
 * The words of the place pages' candidate list (scripts/candidates.ts), one block per site
 * language. Kept apart from page-words.ts so the list is one module with its words. The
 * types make the compiler ask for every word of a new language. `n` arrives formatted in the
 * language (Intl), names already in the language or marked as English.
 */
import type { SiteLocale } from "../packages/model/src/locales.ts";

export interface CandidateWords {
  /** The list's heading. */
  heading: string;
  /** Beside the candidate the map's point stands on. */
  onMap: string;
  /** Another candidate's distance from the map's point. */
  km: (n: string) => string;
  under1: string;
  /** A candidate on the map's point itself (two records of one spot). */
  same: string;
  /** OpenBible's vote count for a candidate (assessments of sources, not distinct sources). */
  votes: (n: string) => string;
  /** "On the map: et-Tell — the largest share …": the lead-in before the map's candidate. */
  follows: string;
  /** Why the map shows it: the largest share. */
  lead: string;
  /** Why: OpenBible's first identification, which is not the largest share. */
  first: string;
  /** Why: OpenBible rates none of them. */
  unrated: string;
  /** Why: chosen by hand (content/place-points.json) where the votes and atlases are elsewhere. */
  hand: (lead: string, votesMap: string, votesLead: string) => string;
  /** Why: chosen by hand, with a close count of OpenBible's assessments. */
  handClose: (lead: string, votesMap: string, votesLead: string) => string;
  /** Why: set by hand on the point of a record OpenBible calls the same place. */
  sameAs: (target: string) => string;
  /** The link to OpenBible's record of the place, which lists its sources. */
  record: string;
  /** The link to the methodology's section on the list. */
  how: string;
}

export const CANDIDATE_WORDS: Record<SiteLocale, CandidateWords> = {
  en: {
    heading: "Candidate sites",
    onMap: "on the map",
    km: (n) => `${n}\u00a0km from the map's point`,
    under1: "under 1\u00a0km from the map's point",
    same: "at the map's point",
    votes: (n) => `OpenBible votes: ${n}`,
    follows: "On the map",
    lead: "the largest share of OpenBible's assessment",
    first: "OpenBible's first identification",
    unrated: "OpenBible's first identification; it rates none of them",
    hand: (lead, vm, vl) =>
      `more of OpenBible's assessments name it (${vm} to ${vl}); ${lead} leads only because OpenBible ranks by the confidence of scholarship since 2010`,
    handClose: (lead, vm, vl) =>
      `chosen by hand (see the methodology): OpenBible's assessments are close, ${vm} to ${vl}, and ${lead} leads because OpenBible ranks by the confidence of scholarship since 2010`,
    sameAs: (t) => `set by hand on the point of ${t}, which OpenBible calls the same place`,
    record: "OpenBible's record, with its sources",
    how: "how this list is read",
  },
  ru: {
    heading: "Предполагаемые места",
    onMap: "на карте",
    km: (n) => `${n}\u00a0км от точки на карте`,
    under1: "меньше 1\u00a0км от точки на карте",
    same: "в точке на карте",
    votes: (n) => `голосов на OpenBible: ${n}`,
    follows: "На карте",
    lead: "наибольшая доля в оценке OpenBible",
    first: "первое отождествление OpenBible",
    unrated: "первое отождествление OpenBible; ни одно из мест оно не оценивает",
    hand: (lead, vm, vl) =>
      `его называет больше оценок OpenBible (${vm} против ${vl}); ${lead} впереди лишь потому, что OpenBible ранжирует по уверенности исследований с 2010 года`,
    handClose: (lead, vm, vl) =>
      `выбрано вручную (см. методологию): оценки OpenBible почти равны, ${vm} против ${vl}, а ${lead} впереди потому, что OpenBible ранжирует по уверенности исследований с 2010 года`,
    sameAs: (t) =>
      `поставлено вручную в точку места ${t}, которое OpenBible называет тем же местом`,
    record: "запись OpenBible с источниками",
    how: "как читать этот список",
  },
  uk: {
    heading: "Імовірні місця",
    onMap: "на мапі",
    km: (n) => `${n}\u00a0км від точки на мапі`,
    under1: "менше 1\u00a0км від точки на мапі",
    same: "у точці на мапі",
    votes: (n) => `голосів на OpenBible: ${n}`,
    follows: "На мапі",
    lead: "найбільша частка в оцінці OpenBible",
    first: "перше ототожнення OpenBible",
    unrated: "перше ототожнення OpenBible; жодного з місць воно не оцінює",
    hand: (lead, vm, vl) =>
      `його називає більше оцінок OpenBible (${vm} проти ${vl}); ${lead} попереду лише тому, що OpenBible ранжує за впевненістю досліджень від 2010 року`,
    handClose: (lead, vm, vl) =>
      `обрано вручну (див. методологію): оцінки OpenBible майже рівні, ${vm} проти ${vl}, а ${lead} попереду тому, що OpenBible ранжує за впевненістю досліджень від 2010 року`,
    sameAs: (t) => `поставлено вручну в точку місця ${t}, яке OpenBible називає тим самим місцем`,
    record: "запис OpenBible із джерелами",
    how: "як читати цей список",
  },
  es: {
    heading: "Sitios candidatos",
    onMap: "en el mapa",
    km: (n) => `a ${n}\u00a0km del punto del mapa`,
    under1: "a menos de 1\u00a0km del punto del mapa",
    same: "en el punto del mapa",
    votes: (n) => `votos en OpenBible: ${n}`,
    follows: "En el mapa",
    lead: "la mayor proporción en la valoración de OpenBible",
    first: "la primera identificación de OpenBible",
    unrated: "la primera identificación de OpenBible, que no valora ninguno",
    hand: (lead, vm, vl) =>
      `más valoraciones de OpenBible lo nombran (${vm} frente a ${vl}); ${lead} va delante solo porque OpenBible ordena por la confianza de los estudios desde 2010`,
    handClose: (lead, vm, vl) =>
      `elegido a mano (véase la metodología): las valoraciones de OpenBible están parejas, ${vm} frente a ${vl}, y ${lead} va delante porque OpenBible ordena por la confianza de los estudios desde 2010`,
    sameAs: (t) => `situado a mano en el punto de ${t}, que OpenBible llama el mismo lugar`,
    record: "el registro de OpenBible, con sus fuentes",
    how: "cómo leer esta lista",
  },
  pt: {
    heading: "Locais candidatos",
    onMap: "no mapa",
    km: (n) => `a ${n}\u00a0km do ponto do mapa`,
    under1: "a menos de 1\u00a0km do ponto do mapa",
    same: "no ponto do mapa",
    votes: (n) => `votos no OpenBible: ${n}`,
    follows: "No mapa",
    lead: "a maior proporção na avaliação do OpenBible",
    first: "a primeira identificação do OpenBible",
    unrated: "a primeira identificação do OpenBible, que não avalia nenhum deles",
    hand: (lead, vm, vl) =>
      `mais avaliações do OpenBible o indicam (${vm} contra ${vl}); ${lead} vem à frente só porque o OpenBible ordena pela confiança dos estudos desde 2010`,
    handClose: (lead, vm, vl) =>
      `escolhido à mão (ver a metodologia): as avaliações do OpenBible estão próximas, ${vm} contra ${vl}, e ${lead} vem à frente porque o OpenBible ordena pela confiança dos estudos desde 2010`,
    sameAs: (t) => `posto à mão no ponto de ${t}, que o OpenBible chama de mesmo lugar`,
    record: "o registro do OpenBible, com as suas fontes",
    how: "como ler esta lista",
  },
  de: {
    heading: "Mögliche Stätten",
    onMap: "auf der Karte",
    km: (n) => `${n}\u00a0km vom Kartenpunkt`,
    under1: "unter 1\u00a0km vom Kartenpunkt",
    same: "am Kartenpunkt",
    votes: (n) => `Stimmen bei OpenBible: ${n}`,
    follows: "Auf der Karte",
    lead: "der größte Anteil an der Bewertung von OpenBible",
    first: "die erste Identifizierung von OpenBible",
    unrated: "die erste Identifizierung von OpenBible, das keine der Stätten bewertet",
    hand: (lead, vm, vl) =>
      `mehr Bewertungen bei OpenBible nennen sie (${vm} zu ${vl}); ${lead} liegt nur vorn, weil OpenBible nach der Zuversicht der Forschung seit 2010 ordnet`,
    handClose: (lead, vm, vl) =>
      `von Hand gewählt (siehe Methodik): die Bewertungen bei OpenBible liegen nah beieinander, ${vm} zu ${vl}, und ${lead} liegt vorn, weil OpenBible nach der Zuversicht der Forschung seit 2010 ordnet`,
    sameAs: (t) => `von Hand auf den Punkt von ${t} gesetzt, das OpenBible denselben Ort nennt`,
    record: "der Eintrag bei OpenBible mit seinen Quellen",
    how: "wie diese Liste zu lesen ist",
  },
  fr: {
    heading: "Sites candidats",
    onMap: "sur la carte",
    km: (n) => `à ${n}\u00a0km du point de la carte`,
    under1: "à moins de 1\u00a0km du point de la carte",
    same: "au point de la carte",
    votes: (n) => `votes sur OpenBible\u00a0: ${n}`,
    follows: "Sur la carte",
    lead: "la plus grande part dans l’estimation d’OpenBible",
    first: "la première identification d’OpenBible",
    unrated: "la première identification d’OpenBible, qui n’en évalue aucun",
    hand: (lead, vm, vl) =>
      `davantage d’évaluations d’OpenBible le nomment (${vm} contre ${vl})\u00a0; ${lead} n’est en tête que parce qu’OpenBible classe selon la confiance des études depuis 2010`,
    handClose: (lead, vm, vl) =>
      `choisi à la main (voir la méthodologie)\u00a0: les évaluations d’OpenBible sont proches, ${vm} contre ${vl}, et ${lead} est en tête parce qu’OpenBible classe selon la confiance des études depuis 2010`,
    sameAs: (t) => `placé à la main au point de ${t}, qu’OpenBible dit être le même lieu`,
    record: "la notice d’OpenBible, avec ses sources",
    how: "comment lire cette liste",
  },
  it: {
    heading: "Siti candidati",
    onMap: "sulla mappa",
    km: (n) => `a ${n}\u00a0km dal punto della mappa`,
    under1: "a meno di 1\u00a0km dal punto della mappa",
    same: "nel punto della mappa",
    votes: (n) => `voti su OpenBible: ${n}`,
    follows: "Sulla mappa",
    lead: "la quota maggiore nella stima di OpenBible",
    first: "la prima identificazione di OpenBible",
    unrated: "la prima identificazione di OpenBible, che non ne valuta nessuno",
    hand: (lead, vm, vl) =>
      `più valutazioni di OpenBible lo indicano (${vm} contro ${vl}); ${lead} è in testa solo perché OpenBible ordina secondo la fiducia degli studi dal 2010`,
    handClose: (lead, vm, vl) =>
      `scelto a mano (vedi la metodologia): le valutazioni di OpenBible sono vicine, ${vm} contro ${vl}, e ${lead} è in testa perché OpenBible ordina secondo la fiducia degli studi dal 2010`,
    sameAs: (t) => `posto a mano nel punto di ${t}, che OpenBible indica come lo stesso luogo`,
    record: "la voce di OpenBible, con le sue fonti",
    how: "come leggere questo elenco",
  },
  pl: {
    heading: "Proponowane lokalizacje",
    onMap: "na mapie",
    km: (n) => `${n}\u00a0km od punktu na mapie`,
    under1: "niecały 1\u00a0km od punktu na mapie",
    same: "w punkcie na mapie",
    votes: (n) => `głosy w OpenBible: ${n}`,
    follows: "Na mapie",
    lead: "największy udział w ocenie OpenBible",
    first: "pierwsza identyfikacja OpenBible",
    unrated: "pierwsza identyfikacja OpenBible, które nie ocenia żadnej z nich",
    hand: (lead, vm, vl) =>
      `wskazuje ją więcej ocen w OpenBible (${vm} do ${vl}); ${lead} prowadzi tylko dlatego, że OpenBible porządkuje według pewności badań od 2010 roku`,
    handClose: (lead, vm, vl) =>
      `wybrane ręcznie (zob. metodologię): oceny w OpenBible są bliskie, ${vm} do ${vl}, a ${lead} prowadzi, bo OpenBible porządkuje według pewności badań od 2010 roku`,
    sameAs: (t) =>
      `umieszczone ręcznie w punkcie miejsca ${t}, które OpenBible uznaje za to samo miejsce`,
    record: "rekord OpenBible ze źródłami",
    how: "jak czytać tę listę",
  },
  nl: {
    heading: "Mogelijke locaties",
    onMap: "op de kaart",
    km: (n) => `${n}\u00a0km van het kaartpunt`,
    under1: "minder dan 1\u00a0km van het kaartpunt",
    same: "op het kaartpunt",
    votes: (n) => `stemmen bij OpenBible: ${n}`,
    follows: "Op de kaart",
    lead: "het grootste aandeel in de beoordeling van OpenBible",
    first: "de eerste identificatie van OpenBible",
    unrated: "de eerste identificatie van OpenBible, dat geen ervan beoordeelt",
    hand: (lead, vm, vl) =>
      `meer beoordelingen bij OpenBible noemen haar (${vm} tegen ${vl}); ${lead} staat alleen voor omdat OpenBible rangschikt naar het vertrouwen van het onderzoek sinds 2010`,
    handClose: (lead, vm, vl) =>
      `met de hand gekozen (zie de methodologie): de beoordelingen bij OpenBible liggen dicht bij elkaar, ${vm} tegen ${vl}, en ${lead} staat voor omdat OpenBible rangschikt naar het vertrouwen van het onderzoek sinds 2010`,
    sameAs: (t) => `met de hand op het punt van ${t} gezet, dat OpenBible dezelfde plaats noemt`,
    record: "de vermelding bij OpenBible, met haar bronnen",
    how: "hoe deze lijst te lezen",
  },
  cs: {
    heading: "Možné lokality",
    onMap: "na mapě",
    km: (n) => `${n}\u00a0km od bodu na mapě`,
    under1: "necelý 1\u00a0km od bodu na mapě",
    same: "v bodě na mapě",
    votes: (n) => `hlasy na OpenBible: ${n}`,
    follows: "Na mapě",
    lead: "největší podíl v hodnocení OpenBible",
    first: "první identifikace OpenBible",
    unrated: "první identifikace OpenBible, které žádnou z nich nehodnotí",
    hand: (lead, vm, vl) =>
      `uvádí ji víc hodnocení na OpenBible (${vm} proti ${vl}); ${lead} vede jen proto, že OpenBible řadí podle jistoty bádání od roku 2010`,
    handClose: (lead, vm, vl) =>
      `zvoleno ručně (viz metodiku): hodnocení na OpenBible jsou těsná, ${vm} proti ${vl}, a ${lead} vede, protože OpenBible řadí podle jistoty bádání od roku 2010`,
    sameAs: (t) => `umístěno ručně do bodu místa ${t}, které OpenBible označuje za totéž místo`,
    record: "záznam OpenBible s prameny",
    how: "jak tento seznam číst",
  },
  sv: {
    heading: "Möjliga platser",
    onMap: "på kartan",
    km: (n) => `${n}\u00a0km från kartans punkt`,
    under1: "under 1\u00a0km från kartans punkt",
    same: "vid kartans punkt",
    votes: (n) => `röster hos OpenBible: ${n}`,
    follows: "På kartan",
    lead: "den största andelen i OpenBibles bedömning",
    first: "OpenBibles första identifiering",
    unrated: "OpenBibles första identifiering; den bedömer ingen av dem",
    hand: (lead, vm, vl) =>
      `fler bedömningar hos OpenBible nämner den (${vm} mot ${vl}); ${lead} leder bara för att OpenBible rangordnar efter forskningens säkerhet sedan 2010`,
    handClose: (lead, vm, vl) =>
      `vald för hand (se metodiken): bedömningarna hos OpenBible är jämna, ${vm} mot ${vl}, och ${lead} leder för att OpenBible rangordnar efter forskningens säkerhet sedan 2010`,
    sameAs: (t) => `satt för hand på punkten för ${t}, som OpenBible kallar samma plats`,
    record: "OpenBibles post med dess källor",
    how: "hur listan ska läsas",
  },
  nb: {
    heading: "Mulige steder",
    onMap: "på kartet",
    km: (n) => `${n}\u00a0km fra kartets punkt`,
    under1: "under 1\u00a0km fra kartets punkt",
    same: "ved kartets punkt",
    votes: (n) => `stemmer hos OpenBible: ${n}`,
    follows: "På kartet",
    lead: "den største andelen i OpenBibles vurdering",
    first: "OpenBibles første identifisering",
    unrated: "OpenBibles første identifisering; den vurderer ingen av dem",
    hand: (lead, vm, vl) =>
      `flere vurderinger hos OpenBible nevner det (${vm} mot ${vl}); ${lead} leder bare fordi OpenBible rangerer etter forskningens sikkerhet siden 2010`,
    handClose: (lead, vm, vl) =>
      `valgt for hånd (se metodikken): vurderingene hos OpenBible er jevne, ${vm} mot ${vl}, og ${lead} leder fordi OpenBible rangerer etter forskningens sikkerhet siden 2010`,
    sameAs: (t) => `satt for hånd på punktet til ${t}, som OpenBible kaller samme sted`,
    record: "OpenBibles post med kildene",
    how: "hvordan listen skal leses",
  },
  tl: {
    heading: "Mga posibleng pook",
    onMap: "nasa mapa",
    km: (n) => `${n}\u00a0km mula sa punto sa mapa`,
    under1: "wala pang 1\u00a0km mula sa punto sa mapa",
    same: "nasa punto mismo sa mapa",
    votes: (n) => `boto sa OpenBible: ${n}`,
    follows: "Sa mapa",
    lead: "ang pinakamalaking bahagdan sa pagtaya ng OpenBible",
    first: "ang unang pagkakakilanlan ng OpenBible",
    unrated:
      "ang unang pagkakakilanlan ng OpenBible; wala itong tinatayang bahagdan para sa alinman",
    hand: (lead, vm, vl) =>
      `mas maraming pagtaya ng OpenBible ang bumabanggit dito (${vm} laban sa ${vl}); nangunguna lamang ang ${lead} dahil inihahanay ng OpenBible ayon sa katiyakan ng mga pag-aaral mula 2010`,
    handClose: (lead, vm, vl) =>
      `pinili sa kamay (tingnan ang metodolohiya): halos pantay ang mga pagtaya ng OpenBible, ${vm} laban sa ${vl}, at nangunguna ang ${lead} dahil inihahanay ng OpenBible ayon sa katiyakan ng mga pag-aaral mula 2010`,
    sameAs: (t) => `inilagay sa kamay sa punto ng ${t}, na tinatawag ng OpenBible na iisang lugar`,
    record: "ang talaan ng OpenBible, kasama ang mga sanggunian nito",
    how: "paano basahin ang listahang ito",
  },
  da: {
    heading: "Mulige lokaliteter",
    onMap: "på kortet",
    km: (n) => `${n}\u00a0km fra kortets punkt`,
    under1: "under 1\u00a0km fra kortets punkt",
    same: "ved kortets punkt",
    votes: (n) => `stemmer hos OpenBible: ${n}`,
    follows: "På kortet",
    lead: "den største andel i OpenBibles vurdering",
    first: "OpenBibles første identifikation",
    unrated: "OpenBibles første identifikation; den vurderer ingen af dem",
    hand: (lead, vm, vl) =>
      `flere vurderinger hos OpenBible nævner den (${vm} mod ${vl}); ${lead} fører kun, fordi OpenBible rangerer efter forskningens sikkerhed siden 2010`,
    handClose: (lead, vm, vl) =>
      `valgt i hånden (se metodikken): vurderingerne hos OpenBible er tætte, ${vm} mod ${vl}, og ${lead} fører, fordi OpenBible rangerer efter forskningens sikkerhed siden 2010`,
    sameAs: (t) => `sat i hånden på punktet for ${t}, som OpenBible kalder samme sted`,
    record: "OpenBibles post med kilderne",
    how: "sådan læses listen",
  },
  sr: {
    heading: "Могуће локације",
    onMap: "на мапи",
    km: (n) => `${n}\u00a0км од тачке на мапи`,
    under1: "мање од 1\u00a0км од тачке на мапи",
    same: "у тачки на мапи",
    votes: (n) => `гласова на OpenBible: ${n}`,
    follows: "На мапи",
    lead: "највећи удео у процени OpenBible",
    first: "прво поистовећење OpenBible",
    unrated: "прво поистовећење OpenBible, које ниједно место не процењује",
    hand: (lead, vm, vl) =>
      `наводи га више процена на OpenBible (${vm} према ${vl}); ${lead} је испред само зато што OpenBible рангира по сигурности истраживања од 2010. године`,
    handClose: (lead, vm, vl) =>
      `изабрано руком (в. методологију): процене на OpenBible су блиске, ${vm} према ${vl}, а ${lead} је испред зато што OpenBible рангира по сигурности истраживања од 2010. године`,
    sameAs: (t) => `постављено руком у тачку места ${t}, које OpenBible назива истим местом`,
    record: "запис OpenBible са изворима",
    how: "како читати овај списак",
  },
  hu: {
    heading: "Lehetséges helyszínek",
    onMap: "a térképen",
    km: (n) => `${n}\u00a0km-re a térkép pontjától`,
    under1: "1 km-nél közelebb a térkép pontjához",
    same: "a térkép pontján",
    votes: (n) => `szavazatok az OpenBible-ön: ${n}`,
    follows: "A térképen",
    lead: "a legnagyobb arány az OpenBible becslésében",
    first: "az OpenBible első azonosítása",
    unrated: "az OpenBible első azonosítása; egyiket sem értékeli",
    hand: (lead, vm, vl) =>
      `több OpenBible-értékelés nevezi meg (${vm} a ${vl} ellenében); ${lead} csak azért áll az élen, mert az OpenBible a 2010 óta folyó kutatás bizonyossága szerint rangsorol`,
    handClose: (lead, vm, vl) =>
      `kézzel választva (lásd a módszertant): az OpenBible értékelései közel állnak, ${vm} a ${vl} ellenében, és ${lead} azért áll az élen, mert az OpenBible a 2010 óta folyó kutatás bizonyossága szerint rangsorol`,
    sameAs: (t) => `kézzel ${t} pontjára téve, amelyet az OpenBible ugyanannak a helynek tart`,
    record: "az OpenBible bejegyzése a forrásaival",
    how: "hogyan olvasandó ez a lista",
  },
  fi: {
    heading: "Mahdolliset sijaintipaikat",
    onMap: "kartalla",
    km: (n) => `${n}\u00a0km kartan pisteestä`,
    under1: "alle 1\u00a0km kartan pisteestä",
    same: "kartan pisteessä",
    votes: (n) => `ääniä OpenBiblessä: ${n}`,
    follows: "Kartalla",
    lead: "suurin osuus OpenBiblen arviossa",
    first: "OpenBiblen ensimmäinen tunnistus",
    unrated: "OpenBiblen ensimmäinen tunnistus; se ei arvioi yhtäkään niistä",
    hand: (lead, vm, vl) =>
      `useampi OpenBiblen arvio mainitsee sen (${vm} vastaan ${vl}); ${lead} on edellä vain siksi, että OpenBible järjestää vuodesta 2010 tehdyn tutkimuksen varmuuden mukaan`,
    handClose: (lead, vm, vl) =>
      `valittu käsin (katso menetelmät): OpenBiblen arviot ovat lähellä toisiaan, ${vm} vastaan ${vl}, ja ${lead} on edellä, koska OpenBible järjestää vuodesta 2010 tehdyn tutkimuksen varmuuden mukaan`,
    sameAs: (t) => `asetettu käsin paikan ${t} pisteeseen, jota OpenBible pitää samana paikkana`,
    record: "OpenBiblen merkintä lähteineen",
    how: "miten luetteloa luetaan",
  },
  vi: {
    heading: "Các vị trí được đề xuất",
    onMap: "trên bản đồ",
    km: (n) => `cách điểm trên bản đồ ${n}\u00a0km`,
    under1: "cách điểm trên bản đồ chưa tới 1\u00a0km",
    same: "tại điểm trên bản đồ",
    votes: (n) => `số phiếu trên OpenBible: ${n}`,
    follows: "Trên bản đồ",
    lead: "tỷ lệ lớn nhất trong đánh giá của OpenBible",
    first: "cách xác định đầu tiên của OpenBible",
    unrated: "cách xác định đầu tiên của OpenBible; OpenBible không đánh giá vị trí nào",
    hand: (lead, vm, vl) =>
      `nhiều đánh giá của OpenBible nêu vị trí này hơn (${vm} so với ${vl}); ${lead} chỉ đứng đầu vì OpenBible xếp hạng theo độ tin cậy của các nghiên cứu từ năm 2010`,
    handClose: (lead, vm, vl) =>
      `chọn thủ công (xem phần phương pháp): các đánh giá của OpenBible gần ngang nhau, ${vm} so với ${vl}, và ${lead} đứng đầu vì OpenBible xếp hạng theo độ tin cậy của các nghiên cứu từ năm 2010`,
    sameAs: (t) => `đặt thủ công tại điểm của ${t}, nơi OpenBible coi là cùng một nơi`,
    record: "mục của OpenBible, kèm các nguồn",
    how: "cách đọc danh sách này",
  },
  ro: {
    heading: "Amplasări posibile",
    onMap: "pe hartă",
    km: (n) => `la ${n}\u00a0km de punctul de pe hartă`,
    under1: "la mai puțin de 1\u00a0km de punctul de pe hartă",
    same: "în punctul de pe hartă",
    votes: (n) => `voturi pe OpenBible: ${n}`,
    follows: "Pe hartă",
    lead: "cea mai mare pondere în estimarea OpenBible",
    first: "prima identificare a OpenBible",
    unrated: "prima identificare a OpenBible, care nu evaluează niciuna",
    hand: (lead, vm, vl) =>
      `o numesc mai multe evaluări OpenBible (${vm} față de ${vl}); ${lead} este în frunte doar pentru că OpenBible ordonează după încrederea studiilor din 2010 încoace`,
    handClose: (lead, vm, vl) =>
      `aleasă manual (vezi metodologia): evaluările OpenBible sunt apropiate, ${vm} față de ${vl}, iar ${lead} este în frunte pentru că OpenBible ordonează după încrederea studiilor din 2010 încoace`,
    sameAs: (t) => `pus manual în punctul lui ${t}, pe care OpenBible îl numește același loc`,
    record: "înregistrarea OpenBible, cu sursele ei",
    how: "cum se citește această listă",
  },
  bg: {
    heading: "Предполагаеми места",
    onMap: "на картата",
    km: (n) => `на ${n}\u00a0км от точката на картата`,
    under1: "на по-малко от 1\u00a0км от точката на картата",
    same: "в точката на картата",
    votes: (n) => `гласове в OpenBible: ${n}`,
    follows: "На картата",
    lead: "най-големият дял в оценката на OpenBible",
    first: "първото отъждествяване на OpenBible",
    unrated: "първото отъждествяване на OpenBible, което не оценява нито едно от местата",
    hand: (lead, vm, vl) =>
      `посочват го повече оценки в OpenBible (${vm} срещу ${vl}); ${lead} е напред само защото OpenBible подрежда по увереността на изследванията от 2010 г. насам`,
    handClose: (lead, vm, vl) =>
      `избрано ръчно (вж. методологията): оценките в OpenBible са близки, ${vm} срещу ${vl}, а ${lead} е напред, защото OpenBible подрежда по увереността на изследванията от 2010 г. насам`,
    sameAs: (t) => `поставено ръчно в точката на ${t}, което OpenBible нарича същото място`,
    record: "записът в OpenBible с източниците",
    how: "как да се чете този списък",
  },
};
