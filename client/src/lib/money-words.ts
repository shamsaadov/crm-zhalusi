// Сумма прописью для печатных форм: 1 250,50 → «Одна тысяча двести пятьдесят рублей 50 копеек».

const ONES_M = ["", "один", "два", "три", "четыре", "пять", "шесть", "семь", "восемь", "девять"];
const ONES_F = ["", "одна", "две", "три", "четыре", "пять", "шесть", "семь", "восемь", "девять"];
const TEENS = [
  "десять",
  "одиннадцать",
  "двенадцать",
  "тринадцать",
  "четырнадцать",
  "пятнадцать",
  "шестнадцать",
  "семнадцать",
  "восемнадцать",
  "девятнадцать",
];
const TENS = ["", "", "двадцать", "тридцать", "сорок", "пятьдесят", "шестьдесят", "семьдесят", "восемьдесят", "девяносто"];
const HUNDREDS = ["", "сто", "двести", "триста", "четыреста", "пятьсот", "шестьсот", "семьсот", "восемьсот", "девятьсот"];

export function plural(n: number, one: string, few: string, many: string) {
  const m10 = n % 10;
  const m100 = n % 100;
  if (m10 === 1 && m100 !== 11) return one;
  if (m10 >= 2 && m10 <= 4 && (m100 < 10 || m100 >= 20)) return few;
  return many;
}

/** Тройка цифр словами; feminine — для тысяч («одна тысяча», «две тысячи»). */
function triad(n: number, feminine: boolean) {
  const words: string[] = [];
  words.push(HUNDREDS[Math.floor(n / 100)]);
  const rest = n % 100;
  if (rest >= 10 && rest < 20) words.push(TEENS[rest - 10]);
  else {
    words.push(TENS[Math.floor(rest / 10)]);
    words.push((feminine ? ONES_F : ONES_M)[rest % 10]);
  }
  return words.filter(Boolean).join(" ");
}

const SCALES: { forms: [string, string, string]; feminine: boolean }[] = [
  { forms: ["", "", ""], feminine: false },
  { forms: ["тысяча", "тысячи", "тысяч"], feminine: true },
  { forms: ["миллион", "миллиона", "миллионов"], feminine: false },
  { forms: ["миллиард", "миллиарда", "миллиардов"], feminine: false },
];

/** Целое число словами (мужской род): 21 → «двадцать один». */
export function integerInWords(value: number) {
  let n = Math.floor(Math.abs(value));
  if (n === 0) return "ноль";
  const parts: string[] = [];
  for (let i = 0; n > 0 && i < SCALES.length; i++) {
    const chunk = n % 1000;
    if (chunk) {
      const { forms, feminine } = SCALES[i];
      const scale = forms[0] ? plural(chunk, ...forms) : "";
      parts.unshift([triad(chunk, feminine), scale].filter(Boolean).join(" "));
    }
    n = Math.floor(n / 1000);
  }
  return parts.join(" ");
}

/** «Одна тысяча двести пятьдесят рублей 50 копеек». */
export function rublesInWords(amount: number) {
  const kop = Math.round(Math.abs(amount) * 100);
  const rub = Math.floor(kop / 100);
  const k = kop % 100;
  const words = integerInWords(rub);
  const text = `${words} ${plural(rub, "рубль", "рубля", "рублей")} ${String(k).padStart(2, "0")} ${plural(k, "копейка", "копейки", "копеек")}`;
  return text.charAt(0).toUpperCase() + text.slice(1);
}
