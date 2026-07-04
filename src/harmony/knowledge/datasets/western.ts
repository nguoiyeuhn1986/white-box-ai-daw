import type { HarmonyProfileDataset, WesternStyleId } from "../knowledgeTypes";
import { MAJOR_SCALE, triadsFromScale } from "./helpers";

const LYDIAN_SCALE = [0, 2, 4, 6, 7, 9, 11] as const;
const CONTEMPORARY_SCALE = [0, 1, 4, 6, 7, 10, 11] as const;

const MAJOR_SCALE_DEF = {
  intervals: [...MAJOR_SCALE],
  pitchClasses: [...MAJOR_SCALE],
  labelVi: "Thang trưởng (Ionian)",
  labelEn: "Major scale (Ionian)",
};

const MAJOR_DIATONIC_FUNCTIONS = [
  "Chủ âm (Tonic) — điểm nghỉ và xác lập giọng",
  "Siêu tiến âm cấp II — chuẩn bị hướng về dominant",
  "Trung âm — cầu nối giữa tonic và dominant",
  "Dưới chủ âm (Subdominant) — mở rộng không gian hướng ra xa tonic",
  "Chủ âm phụ (Dominant) — tạo căng thẳng cần giải quyết về tonic",
  "Trung âm tương đối — màu buồn nhẹ, thay thế tonic tạm thời",
  "Tiến âm dẫn (Leading tone) — hợp âm giảm, kéo mạnh về tonic",
];

const MAJOR_DIATONIC_QUALITIES = [
  "I",
  "ii",
  "iii",
  "IV",
  "V",
  "vi",
  "vii°",
];

const MAJOR_CHORDS = triadsFromScale(
  MAJOR_SCALE,
  MAJOR_DIATONIC_QUALITIES,
  MAJOR_DIATONIC_FUNCTIONS
);

const MAJOR_CHARACTERISTIC_INTERVALS = [
  { semitones: 4, nameVi: "Quãng ba trưởng", nameEn: "Major third" },
  { semitones: 7, nameVi: "Quãng năm hoàn hảo", nameEn: "Perfect fifth" },
  { semitones: 11, nameVi: "Quãng bảy lớn (tiến âm dẫn)", nameEn: "Major seventh" },
];

const MAJOR_COLOR_TONES = [
  { semitones: 2, nameVi: "Quãng hai lớn — màu sáng, mở", nameEn: "Major second" },
  { semitones: 9, nameVi: "Quãng sáu lớn — ấm áp, ổn định", nameEn: "Major sixth" },
  { semitones: 5, nameVi: "Quãng bốn hoàn hảo — cảm giác subdominant", nameEn: "Perfect fourth" },
];

const classical: HarmonyProfileDataset = {
  id: "classical",
  category: "western",
  nameVi: "Hòa âm Cổ điển (Common Practice)",
  nameEn: "Classical Common Practice",
  scale: MAJOR_SCALE_DEF,
  chords: MAJOR_CHORDS,
  characteristicIntervals: MAJOR_CHARACTERISTIC_INTERVALS,
  colorTones: MAJOR_COLOR_TONES,
  cadences: [
    {
      id: "authentic",
      labelVi: "Kết âm chính thống (PAC)",
      progression: ["V", "I"],
      descriptionVi:
        "Hợp âm V giải quyết hoàn toàn về I với chủ âm ở soprano; đây là mục tiêu cadential mạnh nhất trong thời kỳ Cổ điển, khẳng định rõ ràng giọng chủ.",
    },
    {
      id: "half",
      labelVi: "Kết âm nửa (HC)",
      progression: ["V", "vi"],
      descriptionVi:
        "Dominant không giải quyết về tonic mà đi tới vi (trung âm tương đối), tạo cảm giác treo lơ lửng — thường dùng để nối đoạn hoặc mở rộng câu nhạc.",
    },
    {
      id: "plagal",
      labelVi: "Kết âm phụ (Amen)",
      progression: ["IV", "I"],
      descriptionVi:
        "Subdominant giải quyết về tonic; màu thanh thản, thường xuất hiện sau kết âm chính thống như lớp xác nhận phụ (Amen cadence).",
    },
    {
      id: "deceptive",
      labelVi: "Kết âm lừa (DC)",
      progression: ["V", "vi"],
      descriptionVi:
        "Kỳ vọng giải quyết về I nhưng chuyển sang vi, gây bất ngờ có kiểm soát — kỹ thuật phổ biến của Haydn, Mozart và Beethoven.",
    },
  ],
  voiceLeadingRules: [
    "Giữ nguyên âm chung (common tone) giữa hai hợp âm liên tiếp khi có thể để dòng nhạc mượt mà.",
    "Các bộ phận chuyển động theo quãng ngắn nhất (voice leading ngắn) — ưu tiên bước nguyên âm (stepwise).",
    "Tránh quãng ba song song (parallel fifths) và quãng tám song song (parallel octaves) giữa các bè ngoài.",
    "Tiến âm dẫn (leading tone) phải đi lên bán cung về chủ âm tonic; không được đi xuống.",
    "Chủ âm phụ (V) nên có quãng bảy lớn hướng lên, quãng hai xuống về tonic khi giải quyết cadence.",
    "Không nhảy quãng kì dị (augmented intervals) trong dòng melody nội bộ.",
    "Đảo âm (inversion) hợp âm để tránh chuyển động quãng lớn ở soprano và giữ khoảng cách bè cân bằng.",
  ],
  commonProgressions: [
    {
      id: "i-iv-v-i",
      labelVi: "Tiến trình cơ bản I–IV–V–I",
      chords: ["I", "IV", "V", "I"],
      romans: ["I", "IV", "V", "I"],
    },
    {
      id: "i-v-vi-iv",
      labelVi: "Vòng hòa âm pop cổ điển I–V–vi–IV",
      chords: ["I", "V", "vi", "IV"],
      romans: ["I", "V", "vi", "IV"],
    },
    {
      id: "ii-v-i",
      labelVi: "Tiến trình ii–V–I (chuẩn bị dominant)",
      chords: ["ii", "V", "I"],
      romans: ["ii", "V", "I"],
    },
    {
      id: "i-vi-iv-v",
      labelVi: "Vòng 50s I–vi–IV–V",
      chords: ["I", "vi", "IV", "V"],
      romans: ["I", "vi", "IV", "V"],
    },
  ],
  emotionalProfileVi:
    "Hòa âm Cổ điển mang tính cân bằng, rõ ràng và có mục tiêu: mỗi hợp âm đều hướng về tonic như điểm đến tất yếu. Cảm xúc thường thanh thoát, trang nghiêm hoặc vui tươi có kiểm soát; căng thẳng được tạo bởi dominant và giải quyết bằng cadence chính thống. Người nghe cảm nhận sự ổn định của trật tự hòa âm và sự thỏa mãn khi quay về chủ âm.",
};

const functional: HarmonyProfileDataset = {
  id: "functional",
  category: "western",
  nameVi: "Hòa âm Chức năng (Functional Harmony)",
  nameEn: "Functional Harmony",
  scale: MAJOR_SCALE_DEF,
  chords: MAJOR_CHORDS,
  characteristicIntervals: [
    ...MAJOR_CHARACTERISTIC_INTERVALS,
    { semitones: 5, nameVi: "Quãng bốn subdominant", nameEn: "Subdominant fourth" },
  ],
  colorTones: MAJOR_COLOR_TONES,
  cadences: [
    {
      id: "tonic-cadence",
      labelVi: "Kết âm về nhóm Tonic (T)",
      progression: ["vi", "I"],
      descriptionVi:
        "Hợp âm thuộc nhóm T (I, vi, iii) xác lập hoặc củng cố cảm giác 'nhà' — ổn định, không cần giải quyết thêm.",
    },
    {
      id: "dominant-cadence",
      labelVi: "Kết âm Dominant → Tonic",
      progression: ["V", "I"],
      descriptionVi:
        "Nhóm D (V, vii°) giải quyết về T; đây là động lực chức năng cốt lõi — dominant tạo căng thẳng, tonic giải phóng.",
    },
    {
      id: "subdominant-cadence",
      labelVi: "Kết âm Subdominant → Tonic",
      progression: ["IV", "I"],
      descriptionVi:
        "Nhóm S (IV, ii) tiến về T; chuyển động từ xa về gần tonic, thường mềm hơn dominant cadence.",
    },
    {
      id: "circle-fifths",
      labelVi: "Chuỗi vòng quãng năm",
      progression: ["vi", "ii", "V", "I"],
      descriptionVi:
        "Mỗi hợp âm là dominant của hợp âm kế tiếp (vòng quãng năm ngược); thể hiện logic chức năng T–S–D–T một cách liên tục.",
    },
  ],
  voiceLeadingRules: [
    "Phân loại mọi hợp âm vào ba nhóm chức năng: Tonic (T), Subdominant (S), Dominant (D).",
    "Chuyển từ S sang D hoặc T là tự nhiên; chuyển trực tiếp D sang S (không qua T) thường tránh trong hòa âm nghiêm ngặt.",
    "Hợp âm cùng nhóm chức năng có thể thay thế lẫn nhau (functional substitution), ví dụ IV thay ii.",
    "Vòng quãng năm (circle of fifths) là xương sống tiến trình: mỗi bước tăng cường hướng về tonic.",
    "Secondary dominant (V/V, V/ii) tạm thời coi hợp âm đích là tonic mini để tăng động lực.",
    "Giữ tiến âm dẫn trong bè nội bộ khi chuyển D → T để cadence rõ ràng.",
    "Phân tích tiến trình theo mục tiêu chức năng cuối cùng, không chỉ theo tên hợp âm.",
  ],
  commonProgressions: [
    {
      id: "t-s-d-t",
      labelVi: "Khung T–S–D–T",
      chords: ["I", "IV", "V", "I"],
      romans: ["I", "IV", "V", "I"],
    },
    {
      id: "circle-descending",
      labelVi: "Vòng quãng năm giảm vi–ii–V–I",
      chords: ["vi", "ii", "V", "I"],
      romans: ["vi", "ii", "V", "I"],
    },
    {
      id: "subdominant-chain",
      labelVi: "Chuỗi subdominant ii–IV–I",
      chords: ["ii", "IV", "I"],
      romans: ["ii", "IV", "I"],
    },
    {
      id: "deceptive-resolution",
      labelVi: "Giải quyết lừa V–vi",
      chords: ["V", "vi"],
      romans: ["V", "vi"],
    },
  ],
  emotionalProfileVi:
    "Hòa âm chức năng mô tả âm nhạc như một hành trình có lý do: căng thẳng và thư giãn luân phiên theo vai trò T–S–D. Người nghe cảm nhận 'câu hỏi' từ subdominant, 'căng thẳng' từ dominant và 'câu trả lời' từ tonic. Cảm xúc rõ ràng, có hướng đi; phù hợp cho storytelling, pop, rock và mọi thể loại dựa trên tonal harmony phương Tây.",
};

const romantic: HarmonyProfileDataset = {
  id: "romantic",
  category: "western",
  nameVi: "Hòa âm Lãng mạn (Romantic)",
  nameEn: "Romantic Harmony",
  scale: MAJOR_SCALE_DEF,
  chords: MAJOR_CHORDS,
  characteristicIntervals: [
    ...MAJOR_CHARACTERISTIC_INTERVALS,
    { semitones: 3, nameVi: "Quãng ba nhỏ — màu thiểu âm", nameEn: "Minor third" },
    { semitones: 8, nameVi: "Quãng sáu nhỏ — màu u buồn", nameEn: "Minor sixth" },
  ],
  colorTones: [
    ...MAJOR_COLOR_TONES,
    { semitones: 6, nameVi: "Quãng ba tăng (augmented) — màu kỳ ảo", nameEn: "Augmented second" },
    { semitones: 10, nameVi: "Quãng bảy nhỏ — màu jazz/blues nhẹ", nameEn: "Minor seventh" },
  ],
  cadences: [
    {
      id: "romantic-deceptive",
      labelVi: "Kết âm lừa kéo dài",
      progression: ["V7", "vi"],
      descriptionVi:
        "Dominant thứ bảy giải quyết lừa về vi, kéo dài căng thẳng cảm xúc thay vì cho sự thỏa mãn ngay lập tức — đặc trưng Chopin, Schumann.",
    },
    {
      id: "interrupted",
      labelVi: "Kết âm gián đoạn",
      progression: ["V", "vi", "IV"],
      descriptionVi:
        "Sau kết âm lừa, tiếp tục đi qua subdominant tạo chuỗi cảm xúc phức tạp, tránh đóng câu quá sớm.",
    },
    {
      id: "plagal-extended",
      labelVi: "Kết âm phụ mở rộng",
      progression: ["iv", "I"],
      descriptionVi:
        "Borrowed chord từ giọng thiểu tạo màu u buồn trước khi về tonic; phổ biến trong lieder và piano romance.",
    },
    {
      id: "enharmonic",
      labelVi: "Chuyển giọng enharmonic",
      progression: ["Ger+6", "I"],
      descriptionVi:
        "Hợp âm tăng sáu Đức (German augmented sixth) giải quyết enharmonic về dominant hoặc tonic — kỹ thuật hòa âm chromatic đỉnh cao thời Lãng mạn.",
    },
  ],
  voiceLeadingRules: [
    "Cho phép chromaticism: chromatic passing tones, altered chords và modulatio tạm thời.",
    "Sử dụng hợp âm bảy (seventh chords) và hợp âm mở rộng (9th, 11th) để tăng chiều sâu cảm xúc.",
    "Borrowed chords từ giọng song song (parallel minor): bII (Neapolitan), iv, bVI.",
    "Augmented sixth chords (It+6, Fr+6, Ger+6) như dominant thay thế chromatic.",
    "Modulation liên tục (continuous modulation) — chuyển giọng mượt qua pivot chord.",
    "Melodic chromaticism ưu tiên bước nguyên âm; nhảy quãng dùng để nhấn mạnh cảm xúc.",
    "Pedal point (nốt giữ) ở bass tạo nền trong khi hòa âm trên thay đổi chromatic.",
  ],
  commonProgressions: [
    {
      id: "chromatic-mediant",
      labelVi: "Trung âm chromatic bVI–I",
      chords: ["bVI", "I"],
      romans: ["bVI", "I"],
    },
    {
      id: "neapolitan-cadence",
      labelVi: "Kết âm Neapolitan bII–V–I",
      chords: ["bII", "V", "I"],
      romans: ["bII", "V", "I"],
    },
    {
      id: "romantic-descent",
      labelVi: "Xuống dòng chromatic I–bVII–bVI–V",
      chords: ["I", "bVII", "bVI", "V"],
      romans: ["I", "bVII", "bVI", "V"],
    },
    {
      id: "augmented-dim",
      labelVi: "Chuỗi tăng–giảm vii°7–I",
      chords: ["vii°7", "I"],
      romans: ["vii°7", "I"],
    },
  ],
  emotionalProfileVi:
    "Hòa âm Lãng mạn khuếch đại mọi cung bậc cảm xúc: từ mơ mộng dịu dàng đến đau khổ dữ dội. Chromaticism, modulatio và hợp âm ngoại lai tạo cảm giác phiêu lưu, như tâm hồn lang thang giữa các giọng. Người nghe thường cảm nhận sự kịch tính, nước mắt và extase — âm nhạc không chỉ trang trí mà kể chuyện nội tâm sâu sắc như thơ ca thời Schubert, Wagner hay Tchaikovsky.",
};

const impressionism: HarmonyProfileDataset = {
  id: "impressionism",
  category: "western",
  nameVi: "Hòa âm Ấn tượng (Impressionism)",
  nameEn: "Impressionist Harmony",
  scale: {
    intervals: [...LYDIAN_SCALE],
    pitchClasses: [...LYDIAN_SCALE],
    labelVi: "Thang Lydian (Ionian #4)",
    labelEn: "Lydian scale",
  },
  chords: triadsFromScale(
    LYDIAN_SCALE,
    ["I", "II", "iii", "#iv°", "V", "vi", "vii"],
    [
      "Chủ âm Lydian — sáng, mơ hồ, thiếu trọng lực cadential",
      "Siêu tiến âm Lydian (trưởng) — màu nổi, không gian mở",
      "Trung âm — cầu nối mềm",
      "Hợp âm giảm trên #IV — đặc trưng Lydian, tạo màu ánh sáng lạ",
      "Dominant Lydian — ít căng thẳng hơn major vì thiếu tiến âm dẫn mạnh",
      "Trung âm tương đối — màu pastel",
      "Hợp âm thiểu bậc VII — modal, không kéo về tonic mạnh",
    ]
  ),
  characteristicIntervals: [
    { semitones: 6, nameVi: "Quãng ba tăng (#4) — đặc trưng Lydian", nameEn: "Augmented fourth (#4)" },
    { semitones: 4, nameVi: "Quãng ba trưởng", nameEn: "Major third" },
    { semitones: 10, nameVi: "Quãng bảy nhỏ — màu modal", nameEn: "Minor seventh" },
  ],
  colorTones: [
    { semitones: 6, nameVi: "Quãng ba tăng — ánh sáng, không khí", nameEn: "Augmented fourth" },
    { semitones: 2, nameVi: "Quãng hai lớn — trong suốt", nameEn: "Major second" },
    { semitones: 9, nameVi: "Quãng sáu lớn — ấm như ánh nắng chiều", nameEn: "Major sixth" },
  ],
  cadences: [
    {
      id: "modal-plagal",
      labelVi: "Kết âm modal mềm",
      progression: ["II", "I"],
      descriptionVi:
        "Không có cadence dominant mạnh; II trưởng về I tạo cảm giác lơ lửng, như sương tan — đặc trưng Debussy, Ravel.",
    },
    {
      id: "whole-tone-drift",
      labelVi: "Trôi dạt toàn âm",
      progression: ["I", "III"],
      descriptionVi:
        "Chuyển qua hợp âm không thuộc thang điệu thuần túy, tạo không gian mơ ảo không có điểm neo tonal rõ.",
    },
    {
      id: "parallel-fifths",
      labelVi: "Song song quãng năm (có chủ ý)",
      progression: ["I", "I"],
      descriptionVi:
        "Debussy chấp nhận parallel fifths để tạo màu sắc — phá quy tắc Cổ điển phục vụ hình ảnh âm thanh.",
    },
    {
      id: "unresolved",
      labelVi: "Kết âm không giải quyết",
      progression: ["V", "Iadd9"],
      descriptionVi:
        "Hợp âm cuối thêm đệm 9 hoặc sus — để lại cảm giác mở, như tranh phong cảnh chưa kể hết.",
    },
  ],
  voiceLeadingRules: [
    "Ưu tiên màu sắc (color) hơn chức năng (function) — hợp âm chọn vì âm sắc, không vì cadence.",
    "Dùng hợp âm bảy mở (open voicings), quartal harmony (xếp theo quãng tư) và planing (song song).",
    "Whole-tone và pentatonic scales làm nguồn melody và hòa âm.",
    "Parallel chord movement (di chuyển song song) tạo hiệu ứng ánh sáng thay đổi.",
    "Tránh leading tone mạnh — không cần giải quyết về tonic; để âm thanh trôi (floating).",
    "Pedal point và ostinato tạo nền tĩnh, trên đó hòa âm thay đổi như phản chiếu nước.",
    "Extended chords (9, 11, 13) không cần giải quyết — là đích đến, không phải điểm đi.",
  ],
  commonProgressions: [
    {
      id: "lydian-float",
      labelVi: "Trôi Lydian I–II–I",
      chords: ["I", "II", "I"],
      romans: ["I", "II", "I"],
    },
    {
      id: "debussy-chain",
      labelVi: "Chuỗi song song Debussy",
      chords: ["I", "I", "I"],
      romans: ["I", "I", "I"],
    },
    {
      id: "modal-vi",
      labelVi: "Dao động I–vi–II",
      chords: ["I", "vi", "II"],
      romans: ["I", "vi", "II"],
    },
    {
      id: "planing-quartal",
      labelVi: "Planing quãng tư",
      chords: ["Cquartal", "Dquartal", "Equartal"],
    },
  ],
  emotionalProfileVi:
    "Hòa âm Ấn tượng gợi hình ảnh hơn kể chuyện: sương mù buổi sáng, ánh nước lung linh, khoảnh khắc thoáng qua. Không còn căng thẳng dominant–tonic cổ điển; thay vào đó là không gian mở, màu pastel và sự mơ hồ có chủ ý. Người nghe như lạc vào tranh Monet — cảm xúc nhẹ nhàng, mơ màng, đôi khi buồn man mác nhưng không bi thảm.",
};

const contemporary: HarmonyProfileDataset = {
  id: "contemporary",
  category: "western",
  nameVi: "Hòa âm Đương đại (Contemporary)",
  nameEn: "Contemporary Harmony",
  scale: {
    intervals: [...CONTEMPORARY_SCALE],
    pitchClasses: [...CONTEMPORARY_SCALE],
    labelVi: "Thang hỗn hợp đương đại (mixed scale)",
    labelEn: "Contemporary mixed scale",
  },
  chords: triadsFromScale(
    CONTEMPORARY_SCALE,
    ["Isus", "bII", "IV", "#IV", "V", "bVII", "VII"],
    [
      "Hợp âm sus/mở — không xác định trưởng thiểu rõ",
      "Neapolitan / chromatic — màu tối, bất ngờ",
      "Subdominant lệch — không gian rộng",
      "Hợp âm tăng bậc IV — kỳ ảo, không ổn định",
      "Dominant mở — căng thẳng không giải quyết hoàn toàn",
      "Borrowed bVII — màu rock/pop đương đại",
      "Leading tone chromatic — hướng về tonic không chắc chắn",
    ]
  ),
  characteristicIntervals: [
    { semitones: 1, nameVi: "Quãng hai nhỏ (b2) — màu Phrygian/chromatic", nameEn: "Minor second" },
    { semitones: 6, nameVi: "Quãng ba tăng — không ổn định", nameEn: "Augmented fourth" },
    { semitones: 10, nameVi: "Quãng bảy nhỏ — màu blues/jazz", nameEn: "Minor seventh" },
  ],
  colorTones: [
    { semitones: 1, nameVi: "Quãng hai nhỏ — căng thẳng vi mô", nameEn: "Minor second" },
    { semitones: 6, nameVi: "Quãng ba tăng — surreal", nameEn: "Augmented fourth" },
    { semitones: 11, nameVi: "Quãng bảy lớn — màu lơ lửng", nameEn: "Major seventh" },
  ],
  cadences: [
    {
      id: "ambiguous",
      labelVi: "Kết âm mơ hồ",
      progression: ["V", "Isus"],
      descriptionVi:
        "Dominant không giải quyết về tonic rõ ràng mà về hợp âm sus — để người nghe tự hoàn thiện cảm giác kết thúc.",
    },
    {
      id: "pedal-cadence",
      labelVi: "Kết âm trên nốt giữ",
      progression: ["bVII", "I"],
      descriptionVi:
        "Hòa âm trên thay đổi trong khi bass giữ nguyên — tạo cảm giác tĩnh động, phổ biến trong ambient và post-rock.",
    },
    {
      id: "chromatic-cluster",
      labelVi: "Cụm chromatic",
      progression: ["cluster", "I"],
      descriptionVi:
        "Cụm âm dày (tone cluster) giải tán về hợp âm đơn giản — hiệu ứng từ Ligeti đến Radiohead.",
    },
    {
      id: "non-resolution",
      labelVi: "Không kết âm",
      progression: ["V", "vi"],
      descriptionVi:
        "Cố ý tránh giải quyết hoàn toàn — bản nhạc có thể lặp vô tận hoặc fade out (minimalism).",
    },
  ],
  voiceLeadingRules: [
    "Chấp nhận dissonance là âm sắc chính, không cần chuẩn bị và giải quyết theo kiểu Cổ điển.",
    "Tone clusters, polytonality và atonality là công cụ hợp lệ.",
    "Minimalism: lặp ostinato và hòa âm chậm thay đổi (phase shifting).",
    "Hợp âm sus2, sus4, add9, no3 — ưu tiên kết cấu mở hơn tam hợp âm truyền thống.",
    "Polymeter và metric modulation không ảnh hưởng voice leading nhưng ảnh hưởng cảm nhận hòa âm.",
    "Extended techniques: prepared piano, harmonics — mở rộng palette ngoài 12-TET.",
    "Phân tích theo set theory hoặc spectralism khi tonal analysis không đủ.",
  ],
  commonProgressions: [
    {
      id: "post-rock-arc",
      labelVi: "Cung post-rock I–bVII–IV–I",
      chords: ["I", "bVII", "IV", "I"],
      romans: ["I", "bVII", "IV", "I"],
    },
    {
      id: "minimal-loop",
      labelVi: "Vòng lặp tối giản",
      chords: ["Isus2", "bVII", "IV", "Isus2"],
    },
    {
      id: "chromatic-walk",
      labelVi: "Đi bước chromatic",
      chords: ["I", "bII", "II", "bIII"],
    },
    {
      id: "quartal-stack",
      labelVi: "Xếp chồng quãng tư",
      chords: ["C4", "G4", "D4", "A4"],
    },
  ],
  emotionalProfileVi:
    "Hòa âm Đương đại từ chối công thức cảm xúc đơn giản: có thể trống rỗng, ám ảnh, kỳ ảo hoặc bùng nổ mà không cần cadence cổ điển. Người nghe đối mặt với sự không chắc chắn — dissonance, repetition và ambiguity tạo trải nghiệm hiện đại, từ Arvo Pärt tĩnh lặng đến Stravinsky gai góc hay thế giới nhạc phim đương đại.",
};

const jazz: HarmonyProfileDataset = {
  id: "jazz",
  category: "western",
  nameVi: "Hòa âm Jazz",
  nameEn: "Jazz Harmony",
  scale: MAJOR_SCALE_DEF,
  chords: [
  ...MAJOR_CHORDS.map((c, i) => ({
      ...c,
      symbol: ["Imaj7", "iim7", "iiim7", "IVmaj7", "V7", "vim7", "viim7b5"][i],
      roman: ["Imaj7", "iim7", "iiim7", "IVmaj7", "V7", "vim7", "viim7b5"][i],
      functionVi: [
        "Chủ âm bảy lớn — ổn định jazz, màu ấm",
        "Siêu tiến âm bảy nhỏ — chuẩn bị ii–V",
        "Trung âm bảy nhỏ — cầu nối mềm",
        "Dưới chủ âm bảy lớn — màu subdominant jazz",
        "Dominant bảy — động lực ii–V–I",
        "Trung âm tương đối bảy nhỏ — màu melancholy jazz",
        "Half-diminished bảy — tiến âm dẫn jazz về tonic",
      ][i],
    })),
  ],
  characteristicIntervals: [
    { semitones: 4, nameVi: "Quãng ba trưởng — nền tảng maj7", nameEn: "Major third" },
    { semitones: 10, nameVi: "Quãng bảy nhỏ — đặc trưng dominant 7", nameEn: "Minor seventh" },
    { semitones: 11, nameVi: "Quãng bảy lớn — màu maj7", nameEn: "Major seventh" },
  ],
  colorTones: [
    { semitones: 2, nameVi: "Quãng 9 (tone màu) — màu jazz sáng", nameEn: "Ninth extension" },
    { semitones: 5, nameVi: "Quãng 11 — màu Lydian jazz", nameEn: "Eleventh extension" },
    { semitones: 9, nameVi: "Quãng 13 — màu dominant phong phú", nameEn: "Thirteenth extension" },
  ],
  cadences: [
    {
      id: "ii-v-i",
      labelVi: "Cadence jazz ii–V–I",
      progression: ["iim7", "V7", "Imaj7"],
      descriptionVi:
        "Xương sống jazz: siêu tiến âm bảy nhỏ → dominant bảy → chủ âm bảy lớn; có thể lặp, transpose hoặc thay hợp âm substitute.",
    },
    {
      id: "turnaround",
      labelVi: "Turnaround I–vi–ii–V",
      progression: ["Imaj7", "vim7", "iim7", "V7"],
      descriptionVi:
        "Vòng quay chuẩn cuối chorus — trả về đầu form sau khi solo hoặc melody kết thúc.",
    },
    {
      id: "tritone-sub",
      labelVi: "Thay thế tritone V7alt → Imaj7",
      progression: ["bII7", "Imaj7"],
      descriptionVi:
        "Dominant substitute cách tritone — cùng third và seventh với V7 gốc, tạo đường đi chromatic mượt.",
    },
    {
      id: "backdoor",
      labelVi: "Backdoor cadence bVII7 → Imaj7",
      progression: ["bVII7", "Imaj7"],
      descriptionVi:
        "Dominant từ giọng thiểu hòa tan (borrowed) — màu bluesy, phổ biến hard bop và soul jazz.",
    },
  ],
  voiceLeadingRules: [
    "Ưu tiên guide tones (3rd và 7th) di chuyển ngắn gọn giữa các hợp âm bảy.",
    "Extensions (9, 11, 13) có thể thay đổi tự do nếu guide tones được giữ logic.",
    "Tritone substitution: thay V7 bằng dominant cách tritone — third và seventh giữ nguyên chức năng.",
    "Drop 2, drop 3 voicings cho guitar và piano comping — tránh chuyển động quãng lớn ở inner voices.",
    "Avoid notes: tránh natural 11 trên dominant maj — dùng #11 hoặc bỏ.",
    "ii–V–I có thể thêm ii–V trước mọi target chord (secondary ii–V).",
    "Shell voicings (root–3rd–7th) đủ cho comping; extensions thêm khi solo hoặc big band.",
  ],
  commonProgressions: [
    {
      id: "ii-v-i-major",
      labelVi: "ii–V–I trưởng",
      chords: ["iim7", "V7", "Imaj7"],
      romans: ["iim7", "V7", "Imaj7"],
    },
    {
      id: "rhythm-changes",
      labelVi: "Rhythm changes (A section)",
      chords: ["Imaj7", "vim7", "iim7", "V7"],
      romans: ["Imaj7", "vim7", "iim7", "V7"],
    },
    {
      id: "blues-jazz",
      labelVi: "Blues jazz 12-bar",
      chords: ["I7", "IV7", "I7", "V7"],
      romans: ["I7", "IV7", "I7", "V7"],
    },
    {
      id: "coltrane-changes",
      labelVi: "Coltrane changes (giản lược)",
      chords: ["Imaj7", "bIIImaj7", "bVImaj7", "IImaj7", "V7", "Imaj7"],
    },
  ],
  emotionalProfileVi:
    "Hòa âm Jazz là sự kết hợp giữa kỷ luật hòa âm chức năng và tự do biểu cảm: swing, blue notes và extended chords tạo cảm giác sophisticated, urban và deeply human. Người nghe cảm nhận conversation giữa các nghệ sĩ — căng thẳng và giải quyết luôn có twist (substitution, alteration), từ cocktail lounge nhẹ nhàng đến bebop căng thẳng hay ballad jazz đầy nước mắt.",
};

export const WESTERN_PROFILES: Record<WesternStyleId, HarmonyProfileDataset> = {
  classical,
  functional,
  romantic,
  impressionism,
  contemporary,
  jazz,
};
