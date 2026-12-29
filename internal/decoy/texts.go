package decoy

// text is what a page of one topic is assembled from. Everything is invented: no real names,
// addresses or phone numbers.
type text struct {
	subject, itemsTitle                 string
	names, slogans, leads, about, notes []string
	items                               [][2]string
}

var words = map[string]struct{ about, notes string }{
	"ru": {"О нас", "Заметки"},
	"en": {"About", "Notes"},
}

var topics = []string{"bakery", "photo", "garden", "wood", "bikes", "books"}

var texts = map[string]map[string]text{
	"ru": {
		"bakery": {
			subject: "домашняя выпечка", itemsTitle: "Что печём",
			names:   []string{"Тёплая корка", "Пять буханок", "Хлеб и тмин", "Закваска №3", "Ржаной угол"},
			slogans: []string{"Хлеб на закваске без спешки", "Печём небольшими партиями", "Свежий хлеб по утрам", "Простой хлеб из трёх ингредиентов"},
			leads:   []string{"Маленькая домашняя пекарня: мука, вода, соль и много времени.", "Замешиваем вечером, печём на рассвете, к обеду обычно ничего не остаётся.", "Рецепты и заметки о хлебе, который получается не с первого раза."},
			about:   []string{"Начинали с одной формы и старой духовки.", "Закваску кормим каждый день, даже в отпуске.", "Не гонимся за ассортиментом: лучше пять видов хлеба, но хороших.", "Муку берём у небольшой мельницы и записываем каждую партию."},
			notes:   []string{"Летом тесто поднимается вдвое быстрее, поэтому воду берём из холодильника.", "Новый противень держит жар лучше старого.", "Хлеб с семечками теперь по средам и субботам.", "Попробовали цельнозерновую чиабатту. Пока спорно."},
			items:   [][2]string{{"Ржаной на закваске", "Плотный, с кислинкой, хранится почти неделю."}, {"Пшеничный подовый", "Хрустящая корка и крупные поры."}, {"Булочки с кардамоном", "Печём по выходным, разбирают первыми."}, {"Фокачча", "Оливковое масло, розмарин и крупная соль."}, {"Овсяное печенье", "Без лишнего сахара, с изюмом."}, {"Бородинский", "С кориандром, по старому рецепту."}, {"Гречишный", "Тёмный мякиш и ореховый вкус."}},
		},
		"photo": {
			subject: "фотодневник", itemsTitle: "Серии",
			names:   []string{"Тихий кадр", "Плёнка 36", "Серый свет", "Полдень и тень", "Дальномер"},
			slogans: []string{"Снимаю медленно", "Город, свет и случайные люди", "Дневник на плёнке", "Кадры с долгих прогулок"},
			leads:   []string{"Несколько плёнок в месяц, долгие прогулки и иногда ремонт старых камер.", "Фотографии без обработки и почти без подписей.", "Здесь остаются кадры, которые хочется пересмотреть через год."},
			about:   []string{"Снимаю на две камеры, обе старше меня.", "Проявляю дома, сканирую по воскресеньям.", "Люблю туман, пустые платформы и боковой свет.", "Выставок не планирую, просто веду архив."},
			notes:   []string{"Нашёл в шкафу плёнку, просроченную на девять лет. Работает.", "Поменял уплотнители в камере: засветки пропали.", "Зимой батарейка экспонометра живёт полчаса.", "Следующая серия будет про рынки."},
			items:   [][2]string{{"Набережная до рассвета", "Двенадцать кадров, из них удачных четыре."}, {"Дворы", "Бельё, велосипеды и коты на капотах."}, {"Последняя электричка", "Высокая чувствительность и дрожащие руки."}, {"Оранжерея", "Запотевший объектив пошёл на пользу."}, {"Старая железная дорога", "Сорок километров пешком и две плёнки."}, {"Окна", "Один и тот же дом в разные месяцы."}, {"Первый снег", "Снято за двадцать минут, потом всё растаяло."}},
		},
		"garden": {
			subject: "заметки о саде", itemsTitle: "На грядках",
			names:   []string{"Шесть грядок", "Сад за забором", "Лейка и тяпка", "Поздняя рассада", "Кислая почва"},
			slogans: []string{"Сад без суеты", "Растим, ошибаемся, записываем", "Маленький огород с большими планами", "Что выросло, то выросло"},
			leads:   []string{"Записки о небольшом участке: что посадили, что взошло и что съели улитки.", "Огород выходного дня и честный список неудач.", "Семена, компост и наблюдения за погодой."},
			about:   []string{"Участок достался заросшим, первый год ушёл на расчистку.", "Поливаем дождевой водой из двух бочек.", "Сорта подбираем под короткое лето.", "Дневник ведём, чтобы не повторять одни и те же ошибки."},
			notes:   []string{"Укрывной материал спас перцы от майских заморозков.", "Кабачков снова слишком много.", "Мульча из скошенной травы работает лучше покупной.", "Осенью пересаживаем смородину."},
			items:   [][2]string{{"Томаты", "Пять сортов, лучше всех показал себя самый простой."}, {"Чеснок под зиму", "Сажаем в октябре и забываем до весны."}, {"Пряные травы", "Тимьян и мята растут почти сами."}, {"Тыква", "Заняла половину участка и не извиняется."}, {"Клубника", "Второй год на приподнятых грядках."}, {"Горох", "До кухни не доходит, съедаем на месте."}, {"Компост", "Два ящика, перекладываем раз в сезон."}},
		},
		"wood": {
			subject: "столярная мастерская", itemsTitle: "Работы",
			names:   []string{"Сухой дуб", "Верстак", "Рубанок и стружка", "Мастерская на углу", "Ясень и клён"},
			slogans: []string{"Делаем вещи из дерева", "Простая мебель надолго", "Ручная работа без лака и пафоса", "Дерево, клей и терпение"},
			leads:   []string{"Небольшая мастерская: полки, табуреты и всё, что можно собрать без гвоздей.", "Работаем с дубом, ясенем и тем, что удалось спасти от печки.", "Показываем готовые вещи и рассказываем, как они устроены."},
			about:   []string{"Всё началось со сломанного стула.", "Доски сушим сами, на это уходит до двух лет.", "Покрываем маслом и воском, царапины легко убрать.", "Берём немного работы, чтобы не торопиться."},
			notes:   []string{"Наточили все стамески разом, хватило на три недели.", "Клён капризнее дуба, но оно того стоит.", "Старый верстак выровняли и оставили.", "Из обрезков получились неплохие разделочные доски."},
			items:   [][2]string{{"Табурет на трёх ножках", "Стоит ровно на любом полу."}, {"Полка без крепежа", "Держится на соединении «ласточкин хвост»."}, {"Обеденный стол", "Дуб, масло и две недели работы."}, {"Ящик для инструмента", "По чертежу из старого журнала."}, {"Разделочные доски", "Из остатков, каждая своя."}, {"Реставрация стула", "Переклеили, заменили одну ножку."}, {"Рамы", "Узкий профиль из ясеня."}},
		},
		"bikes": {
			subject: "веломастерская", itemsTitle: "Чем занимаемся",
			names:   []string{"Третья передача", "Ровное колесо", "Спица", "Цепь и звезда", "Велогараж"},
			slogans: []string{"Чтобы велосипед ехал тихо", "Чиним и собираем велосипеды", "Старым рамам — вторую жизнь", "Настроим то, что скрипит"},
			leads:   []string{"Гаражная мастерская для тех, кто ездит каждый день.", "Собираем городские велосипеды из старых рам и новых деталей.", "Заметки о ремонте, маршрутах и сломанных спицах."},
			about:   []string{"Сами ездим круглый год, кроме гололёда.", "Чиним так, чтобы потом можно было починить ещё раз.", "Старые детали не выбрасываем: пригодятся.", "Если проще сделать самому, расскажем как."},
			notes:   []string{"Перед зимой смените смазку на густую.", "Чаще всего скрипит подседельный штырь.", "Новый стенд для правки колёс экономит полчаса на каждом.", "Маршрут вдоль реки снова открыт."},
			items:   [][2]string{{"Сезонное обслуживание", "Чистка, смазка, настройка передач и тормозов."}, {"Правка колёс", "Восьмёрки, яйца и лопнувшие спицы."}, {"Сборка на заказ", "Из вашей рамы или из нашей."}, {"Восстановление рам", "Очистка, грунт и порошковая краска."}, {"Замена привода", "Цепь, кассета и звёзды вместе, иначе нет смысла."}, {"Детские велосипеды", "Проверяем всё, что откручивается."}, {"Зимнее хранение", "Подвесим и подкачаем к весне."}},
		},
		"books": {
			subject: "книжный клуб", itemsTitle: "Читаем",
			names:   []string{"Закладка", "Вторая полка", "Книги по четвергам", "Глава первая", "Тихая комната"},
			slogans: []string{"Читаем вместе и спорим вежливо", "Одна книга в месяц", "Книжный клуб без домашних заданий", "Разговоры о прочитанном"},
			leads:   []string{"Собираемся раз в месяц, обсуждаем одну книгу и выбираем следующую.", "Дочитывать не обязательно, но желательно.", "Небольшой круг читателей и длинный список на потом."},
			about:   []string{"Начинали втроём на кухне.", "Книгу выбираем голосованием, ничьи решает монетка.", "Чередуем длинное с коротким.", "Протокол не ведём, но лучшие споры записываем."},
			notes:   []string{"В декабре читаем рассказы: на роман никого не хватает.", "Книги можно брать с общей полки.", "Список на следующий год почти готов.", "Договорились не ругать переводчика, пока не сверили оригинал."},
			items:   [][2]string{{"Семейная сага", "Полгода споров, кто главный герой."}, {"Короткие рассказы", "По одному за вечер."}, {"Путевые заметки", "После них половина клуба купила карты."}, {"Старый детектив", "Убийцу угадали двое."}, {"Научпоп", "Про океан, с картинками."}, {"Письма", "Оказалось интереснее романа."}, {"Пьеса", "Читали по ролям, соседи терпели."}},
		},
	},
	"en": {
		"bakery": {
			subject: "small batch bread", itemsTitle: "What we bake",
			names:   []string{"Warm Crust", "Five Loaves", "Rye Corner", "Slow Oven", "Flour & Salt"},
			slogans: []string{"Bread that takes its time", "Baked in small batches", "Sourdough, mostly", "Three ingredients and patience"},
			leads:   []string{"A tiny home bakery: flour, water, salt and a lot of waiting.", "Mixed in the evening, baked before sunrise, usually gone by noon.", "Recipes and notes about bread that never works the first time."},
			about:   []string{"It started with one tin and an old oven.", "The starter gets fed every day, holidays included.", "We would rather bake five good breads than twenty average ones.", "Every bag of flour behaves differently, so we write things down."},
			notes:   []string{"Dough moves twice as fast in summer; use cold water.", "Seeded loaves are now on Wednesdays and Saturdays.", "The new baking steel holds heat better than the stone did.", "Whole wheat ciabatta: the jury is still out."},
			items:   [][2]string{{"Sourdough rye", "Dense, tangy, good for most of a week."}, {"Country loaf", "Thick crust and an open crumb."}, {"Cardamom buns", "Weekends only, first to go."}, {"Focaccia", "Olive oil, rosemary, coarse salt."}, {"Oat cookies", "Raisins and not much sugar."}, {"Buckwheat bread", "Dark crumb with a nutty taste."}, {"Seeded tin loaf", "The one for toast."}},
		},
		"photo": {
			subject: "photo journal", itemsTitle: "Series",
			names:   []string{"Quiet Frame", "Thirty-Six", "Side Light", "Grey Hours", "Slow Shutter"},
			slogans: []string{"Taking pictures slowly", "Streets, light and strangers", "A journal on film", "Frames from long walks"},
			leads:   []string{"A few rolls a month, long walks and the odd camera repair.", "Pictures with little editing and fewer captions.", "A place for frames worth looking at again next year."},
			about:   []string{"Two cameras, both older than me.", "I develop at home and scan on Sundays.", "Fog, empty platforms and low sun are my favourite things.", "No exhibitions planned, just an archive."},
			notes:   []string{"Found a roll nine years past its date. It still works.", "New light seals: the leaks are gone.", "In winter the meter battery lasts half an hour.", "The next series will be about markets."},
			items:   [][2]string{{"Harbour before dawn", "Twelve frames, four keepers."}, {"Courtyards", "Laundry, bicycles and cats on warm bonnets."}, {"Last train", "Fast film and shaky hands."}, {"The greenhouse", "A fogged lens turned out to help."}, {"Old railway line", "Forty kilometres on foot, two rolls."}, {"Windows", "The same building in different months."}, {"First snow", "Shot in twenty minutes, melted in thirty."}},
		},
		"garden": {
			subject: "garden notes", itemsTitle: "In the beds",
			names:   []string{"Six Raised Beds", "Behind the Fence", "Late Seedlings", "The Muddy Boot", "Second Compost"},
			slogans: []string{"Gardening without a rush", "Growing, failing, taking notes", "A small plot with big plans", "Whatever comes up, comes up"},
			leads:   []string{"Notes from a small plot: what we planted, what came up and what the slugs had.", "A weekend garden and an honest list of failures.", "Seeds, compost and a lot of looking at the sky."},
			about:   []string{"The plot was all brambles; clearing it took a year.", "We water from two rain barrels.", "Varieties are picked for a short summer.", "The diary exists so we stop repeating mistakes."},
			notes:   []string{"Fleece saved the peppers from a late frost.", "Too many courgettes, again.", "Grass clippings beat bought mulch.", "The currants move in autumn."},
			items:   [][2]string{{"Tomatoes", "Five varieties; the plainest one won."}, {"Winter garlic", "Planted in October, forgotten until spring."}, {"Herbs", "Thyme and mint mostly run themselves."}, {"Pumpkins", "Took half the plot and are not sorry."}, {"Strawberries", "Second year in raised beds."}, {"Peas", "Never make it to the kitchen."}, {"Compost", "Two bins, turned once a season."}},
		},
		"wood": {
			subject: "woodworking shop", itemsTitle: "Work",
			names:   []string{"Dry Oak", "Bench & Plane", "Corner Workshop", "Ash and Maple", "Shavings"},
			slogans: []string{"Things made of wood", "Plain furniture that lasts", "Handmade, no fuss", "Wood, glue and patience"},
			leads:   []string{"A small workshop: shelves, stools and anything that holds without nails.", "We work with oak, ash and whatever we save from the fire.", "Finished pieces and notes on how they go together."},
			about:   []string{"It all began with a broken chair.", "We dry our own boards, which can take two years.", "Oil and wax only, so scratches are easy to fix.", "We take on little so there is no hurry."},
			notes:   []string{"Sharpened every chisel at once; it lasted three weeks.", "Maple is fussier than oak and worth it.", "The old bench is flat again and stays.", "Offcuts made rather good chopping boards."},
			items:   [][2]string{{"Three-legged stool", "Steady on any floor."}, {"Shelf without screws", "Held by dovetails alone."}, {"Dining table", "Oak, oil and two weeks."}, {"Tool chest", "From a drawing in an old magazine."}, {"Chopping boards", "Made of leftovers, no two alike."}, {"Chair repair", "Reglued, with one new leg."}, {"Picture frames", "A narrow profile in ash."}},
		},
		"bikes": {
			subject: "bicycle workshop", itemsTitle: "What we do",
			names:   []string{"Third Gear", "True Wheel", "Spoke & Chain", "The Bike Shed", "Quiet Hub"},
			slogans: []string{"Bikes that run quietly", "We fix and build bicycles", "Old frames, new miles", "We find the creak"},
			leads:   []string{"A garage workshop for people who ride every day.", "City bikes built from old frames and new parts.", "Notes on repairs, routes and broken spokes."},
			about:   []string{"We ride all year, except on ice.", "We repair things so they can be repaired again.", "Old parts are kept; they always come in handy.", "If you can do it yourself, we will show you how."},
			notes:   []string{"Switch to a thicker lube before winter.", "Most creaks are the seatpost.", "The new truing stand saves half an hour a wheel.", "The river route is open again."},
			items:   [][2]string{{"Seasonal service", "Clean, lube, gears and brakes."}, {"Wheel truing", "Wobbles, hops and snapped spokes."}, {"Custom builds", "On your frame or one of ours."}, {"Frame restoration", "Stripped, primed and powder coated."}, {"New drivetrain", "Chain, cassette and rings together."}, {"Kids' bikes", "We check everything that unscrews."}, {"Winter storage", "Hung up, pumped up by spring."}},
		},
		"books": {
			subject: "book club", itemsTitle: "Reading",
			names:   []string{"Dog-Eared", "The Second Shelf", "Thursday Pages", "Chapter One", "Quiet Room"},
			slogans: []string{"Reading together, arguing politely", "One book a month", "A book club without homework", "Talking about what we read"},
			leads:   []string{"We meet once a month, discuss one book and choose the next.", "Finishing the book is optional but appreciated.", "A small circle of readers and a long list for later."},
			about:   []string{"There were three of us in a kitchen at first.", "We vote on every book; a coin settles ties.", "Long books alternate with short ones.", "No minutes are kept, only the best arguments."},
			notes:   []string{"December is for short stories; nobody has time for a novel.", "Borrow anything from the shared shelf.", "Next year's list is nearly ready.", "We agreed not to blame the translator without checking."},
			items:   [][2]string{{"A family saga", "Half a year of arguing over the main character."}, {"Short stories", "One an evening."}, {"Travel notes", "Half the club bought maps afterwards."}, {"An old mystery", "Two people guessed the ending."}, {"Popular science", "About the ocean, with pictures."}, {"Letters", "Better than the novel, it turned out."}, {"A play", "Read aloud; the neighbours coped."}},
		},
	},
}
