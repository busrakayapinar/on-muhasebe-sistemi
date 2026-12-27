const FOLD: Record<string, string> = {
  ...{ ı: 'i', ş: 's', ğ: 'g', ü: 'u', ö: 'o', ç: 'c', â: 'a', î: 'i', û: 'u' },
};

/** Veritabanındaki `search_fold` ile aynı eşleme; sözcükler bununla karşılaştırılır. */
export const fold = (text: string): string =>
  text
    .normalize('NFC')
    .replaceAll('İ', 'i')
    .replaceAll('I', 'i')
    .toLowerCase()
    .replace(/[ışğüöçâîû]/g, (letter) => FOLD[letter] ?? letter);

/** Kesme işaretinden sonraki ek atılır ("Çınar'ın" → "cinar"), kalan harf ve rakamlar ayrılır. */
export const wordsOf = (text: string): string[] =>
  fold(text)
    .replace(/([\p{L}.])['’`]\p{L}+/gu, '$1')
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);

/** Türkçede ada en çok eklenen hâl, iyelik ve çoğul ekleri; en fazla üçü art arda gelir. */
const SUFFIX =
  /^(?:l[ae]r|[iu]m[iu]z|[ns]?[iu]n?|y?[aeiu]|[iu]n[iu]n|nd?[ae]n?|[dt][ae]n?|y?l[ae]|[iu]?m|ki){1,3}$/;
const MIN_STEM = 3;

/** "cinarin" ile "cinar" aynı sözcüktür; "cinarcik" değildir. */
export function sameWord(asked: string, known: string): boolean {
  if (asked === known) return true;
  return (
    known.length >= MIN_STEM && asked.startsWith(known) && SUFFIX.test(asked.slice(known.length))
  );
}

/** Tek başına bir ad veya kategori anlatmayan sözcükler. */
const FILLER = new Set(
  `ne kadar kac nedir nasil hangi var varmi yok mi mu misin musun midir oldu olan olarak olacak kaldi
  bana benim bizim bize biz ben sirketin sirketimin sirketimiz sirketimizin firmamiz firmamizin
  toplam toplami toplamda tutar tutari para paramiz param lira tl try goster gosterir gosterin
  soyle soyler listele getir ver verir ozet ozeti ozetle rapor raporu durum durumu durumda position su an
  anda anki simdi guncel mevcut son ile ve veya icin gore dair ait bir bu o da de ki lutfen acaba
  merhaba selam peki tarihinde tarihi tarihli tarihleri tarihler arasi arasinda arasindaki itibariyla
  itibariyle kadarki yapilan yaptik ettik etti ettim edilen odedik odedigimiz aldik gelen giden
  hesap hesabi hesabim hesaplar hesaplarda hesabinda hesaplarimda adli isimli olan cari carinin
  musteri musterisi musterinin tedarikci tedarikcisi tedarikcinin kisi firma firmasi firmasinin
  ltd sti as limited anonim sirketi sirket ticaret sanayi san tic
  the a an is are was were what whats how much many do does did we i me my our us have has had of
  in on at to from for by with and or as total amount show tell give please current currently now
  money there it this that get list between until till company account accounts customer supplier
  net gun gunu gunluk day days kalan yakinda
  vendor contact hi hello so far status summary report`.split(/\s+/),
);
export const isFiller = (word: string): boolean => FILLER.has(word);
