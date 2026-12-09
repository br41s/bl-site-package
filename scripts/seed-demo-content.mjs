// Demo content for scripts/seed-demo.mjs. Data only, no I/O.
//
// `es` is the default language and the source: its `texts` are every config key
// the demo writes, its `images`/`postImages` the illustrations, and its `posts`
// the original blog posts. `de` and `en` are translations of it: only the
// translatable config keys (TRANSLATABLE_CONFIG_KEYS in src/db/database.js), an
// alt text per page image, and one post per Spanish post (`translates` names
// the Spanish title it translates). Facts do not change between languages: it
// is the same fictitious business, town, hours and contact address.
//
// To add a language: add an object of the same shape as `de` and add its code
// to SITE_LANGUAGES. Nothing else in the script is per-language.

const BIZ_PHONE = "+44 20 7946 0018"; // Ofcom reserved "drama" number: cannot reach a real person.

export const SITE_LANGUAGES = ["es", "de", "en"];
export const DEFAULT_LANGUAGE = "es";

export const DEMO = {
  es: {
    setup: {
      companyName: "Bicicletas Ondina (demo)",
      sector: "Taller y tienda de bicicletas",
    },
    texts: {
      site_style: "calida",
      accent_color: "#1f7a8c",
      hero_game: "1",
      radius_style: "rounded",
      theme_default: "",
      biz_city: "Puerto Ondina",
      biz_region: "Región Demo",
      biz_country: "ES",
      biz_street: "Calle del Ejemplo 1",
      biz_postal_code: "00000",
      biz_type: "BicycleStore",
      biz_hours: "L-V 9:30-19:30 · S 10-14",
      biz_price_range: "€€",
      biz_phone: BIZ_PHONE,
      legal_name: "Bicicletas Ondina (empresa ficticia de demostración)",
      legal_id: "B00000000",
      legal_address: "Calle del Ejemplo 1, 00000 Puerto Ondina",
      legal_email: "hola@example.com",
      page_index_title: "Tu bici, *a punto*",
      page_index_subtitle: "Taller y tienda de barrio en Puerto Ondina",
      page_index_desc:
        "En Bicicletas Ondina cuidamos de tu bicicleta como si fuera la nuestra. Somos un taller y tienda de barrio en Puerto Ondina donde puedes traer tu bici a reparar, pedir una puesta a punto o encontrar la siguiente compañera de ruta.\n\nTrabajamos con bicis urbanas, de montaña y eléctricas, y nos gusta explicar cada arreglo con calma para que salgas pedaleando con confianza. Esta es una web de demostración de un negocio ficticio, creada para mostrar cómo queda una página completa.",
      page_index_highlights:
        "Reparaciones el mismo día para averías comunes\nPiezas y accesorios para el día a día\nAsesoramiento cercano, sin prisas",
      page_index_body:
        "## Un taller de confianza\n\nCreemos que una buena bicicleta no necesita complicaciones, solo un mantenimiento honesto y a tiempo. Por eso revisamos cada bici con cuidado y te contamos lo que hace falta y lo que puede esperar.",
      page_quienes_title: "Quiénes *somos*",
      page_quienes_subtitle: "Un taller pequeño con ganas de rodar",
      page_quienes_desc:
        "Bicicletas Ondina nació como un taller de barrio para la gente que usa la bici cada día. Nos mueve una idea sencilla: que cualquier persona pueda salir a rodar con una bicicleta segura y bien ajustada.\n\n### El taller\n\nReparamos y ajustamos bicis de todo tipo, desde la urbana de cada mañana hasta la de montaña del fin de semana. Nos gusta trabajar despacio cuando hace falta y encontrar la solución más práctica.\n\n### La tienda\n\nElegimos accesorios útiles y resistentes: luces, cascos, candados y recambios que de verdad sirven en el día a día. Si dudas, te ayudamos a escoger sin líos.\n\n### El barrio\n\nPuerto Ondina es un lugar inventado, pero el espíritu es real: un comercio cercano donde te conocen y te atienden con paciencia.\n\n> Me explicaron la avería con claridad y la bici quedó como nueva.\n\n— Una clienta del barrio\n\n*Esta página describe un negocio ficticio creado solo para demostración.*",
      page_servicios_title: "Nuestros *servicios*",
      page_servicios_subtitle: "Todo lo que tu bicicleta necesita",
      page_servicios_desc:
        "## Reparación\n\nArreglamos pinchazos, frenos, cambios y cualquier avería que te deje a pie. Revisamos la bici contigo antes de empezar para que sepas qué vamos a hacer.\n\n### Averías del día a día\n\nPinchazos, cadenas, pastillas y ajustes rápidos para que vuelvas a rodar cuanto antes.\n\n### Reparaciones a fondo\n\nCuando el problema pide más tiempo, desmontamos, revisamos y dejamos cada pieza en su sitio.\n\n## Puesta a punto\n\nUna revisión completa para que la bici vaya fina: apriete de tornillería, ajuste de frenos y cambios, y engrase de los puntos clave.\n\n### Revisión de seguridad\n\nComprobamos frenos, ruedas y dirección para que pedalees tranquilo por la ciudad.\n\n## Bicis eléctricas\n\nCuidamos también las bicicletas eléctricas: revisión del sistema, diagnosis básica y consejos para alargar la vida de la batería.\n\n### Cuidado de la batería\n\nTe orientamos sobre carga, almacenamiento y hábitos que ayudan a conservar la autonomía.\n\n## Alquiler\n\nSi quieres dar una vuelta por la costa imaginaria de Puerto Ondina, tenemos bicis de paseo listas para salir.\n\n### Paseo o recado\n\nAlquiler por horas o por día, con casco y candado incluidos para que solo te preocupes de disfrutar.\n\n## Preguntas frecuentes\n\n### ¿Cuánto tarda una reparación sencilla?\n\nLas averías comunes, como un pinchazo o un ajuste de frenos, suelen quedar listas el mismo día según la carga del taller.\n\n### ¿Trabajáis con bicicletas eléctricas?\n\nSí. Hacemos mantenimiento y revisiones básicas de bicis eléctricas y te aconsejamos sobre el cuidado de la batería.\n\n### ¿Hace falta pedir cita?\n\nPara una puesta a punto completa es mejor avisar antes, pero para averías pequeñas puedes pasarte por el taller.\n\n### ¿Esta web corresponde a un negocio real?\n\nNo. Bicicletas Ondina es un negocio ficticio y esta web existe únicamente como demostración de la plataforma.",
      page_contacto_title: "Hablemos de tu *bici*",
      page_contacto_subtitle: "Estamos en Puerto Ondina, barrio inventado y muy ciclista",
      page_contacto_desc:
        "Pásate por el taller o escríbenos y cuéntanos qué necesita tu bicicleta. Atendemos de lunes a viernes de 9:30 a 19:30 y los sábados de 10 a 14.\n\nPuedes llamarnos o escribirnos a hola@example.com. Responderemos con la misma cercanía con la que ajustamos un cambio: sin prisa y con claridad.\n\n*Aviso: esta es una web de demostración. Bicicletas Ondina es un negocio ficticio y los datos de contacto no pertenecen a una empresa real.*",
      page_blog_title: "El blog de *Ondina*",
      page_blog_subtitle: "Consejos sencillos para disfrutar más de la bici",
      servicios_blocks: '{"overview":["refresh","shield","rocket","compass"]}',
    },
    images: [
      {
        key: "page_index_image",
        alt: "Ilustración abstracta de una rueda de bicicleta en tonos azules",
        palette: ["#e8f4f6", "#1f4e5f", "#1f7a8c"],
        motif: "wheel",
        label: "Ondina",
      },
      {
        key: "page_quienes_image",
        alt: "Ilustración abstracta de un taller con herramientas",
        palette: ["#f3efe8", "#5c4a3a", "#d4a373"],
        motif: "wrench",
        label: "Taller",
      },
      {
        key: "page_servicios_image",
        alt: "Ilustración abstracta de una cadena de bicicleta",
        palette: ["#eef5ec", "#3a5a40", "#7aa37a"],
        motif: "chain",
        label: "Servicios",
      },
      {
        key: "page_contacto_image",
        alt: "Ilustración abstracta de un mapa costero",
        palette: ["#eef3f8", "#2f4b6a", "#6b9ac4"],
        motif: "map",
        label: "Puerto Ondina",
      },
      {
        key: "logo",
        alt: "Logotipo de Bicicletas Ondina (demo)",
        palette: ["#1f7a8c", "#ffffff", "#d7f0f3"],
        motif: "logo",
        label: "BO",
      },
    ],
    postImages: [
      {
        key: "post-mantenimiento",
        alt: "Ilustración de herramientas de bicicleta",
        palette: ["#f6f1e9", "#6b4f3a", "#d4a373"],
        motif: "wrench",
        label: "Mantenimiento",
      },
      {
        key: "post-talla",
        alt: "Ilustración de una rueda y un marco de bicicleta",
        palette: ["#eaf4f6", "#1f4e5f", "#4fb3bf"],
        motif: "wheel",
        label: "La talla",
      },
      {
        key: "post-bateria",
        alt: "Ilustración de una batería con rayos suaves",
        palette: ["#f0f6ea", "#4a6a3a", "#9bc47a"],
        motif: "battery",
        label: "Batería",
      },
      {
        key: "post-ruta",
        alt: "Ilustración de un sol sobre una ruta costera",
        palette: ["#f7f3e8", "#b36a3c", "#f2c57c"],
        motif: "sun",
        label: "Ruta",
      },
    ],
    posts: [
      {
        title: "Mantenimiento básico en casa: cinco hábitos que alargan la vida de tu bici",
        excerpt:
          "Cinco gestos sencillos para cuidar tu bicicleta en casa y detectar a tiempo los pequeños problemas.",
        badges: "Mantenimiento, Consejos",
        status: "published",
        imageKey: "post-mantenimiento",
        content: `Cuidar la bicicleta en casa no exige un taller lleno de herramientas. Con unos hábitos sencillos puedes alargar la vida de los componentes y, sobre todo, rodar con más seguridad. La clave está en mirar la bici con regularidad y atender los pequeños avisos antes de que se conviertan en averías.

## Limpia sin obsesionarte

Una bici limpia deja ver mejor los desgastes y evita que la suciedad haga de lija en la cadena. No hace falta un lavado a fondo cada semana: basta con pasar un paño húmedo por el cuadro y limpiar la transmisión cuando notes que acumula grasa negra. Después, seca bien los tornillos y la cadena para que no aparezca óxido.

## Revisa la presión de las ruedas

Rodar con las ruedas blandas aumenta los pinchazos y hace que pedalear cueste más. Comprueba la presión cada pocos días con un inflador que tenga manómetro y ajústala al rango que indica el lateral de la cubierta. Notarás la diferencia desde la primera pedalada.

## Escucha los ruidos

Los crujidos y chasquidos son la forma que tiene la bici de pedir atención. Un sonido al pedalear puede ser un tornillo flojo; un roce continuo, una pastilla mal centrada. No hace falta asustarse, pero sí conviene localizar el ruido y, si no tienes claro el origen, acercarte al taller.

## Engrasa la cadena con medida

La cadena trabaja mucho y agradece una gota de lubricante en cada eslabón de vez en cuando. Pon poca cantidad, gira los pedales hacia atrás y retira el exceso con un paño. Más aceite no significa más protección: el sobrante solo atrae polvo.

## Aprieta lo importante

Antes de salir, comprueba con la mano que las ruedas están bien cerradas y que el manillar no se mueve. Es un gesto de diez segundos que evita sustos. Para tornillos con par específico, como los del potenciómetro o la tija, es mejor usar una llave dinamométrica o dejarlo en manos del taller.

## Preguntas frecuentes

### ¿Cada cuánto debo limpiar la cadena?

Depende del uso y del tiempo, pero una buena referencia es echarle un vistazo cada dos semanas y limpiarla cuando se vea seca o sucia. Si ruedas con lluvia, conviene revisarla al volver.

### ¿Puedo hacer todos los ajustes en casa?

Los ajustes básicos sí, como la presión o la lubricación. Si notas que los frenos no frenan parejos o el cambio salta, lo más seguro es dejarlo en un taller para que quede bien regulado.`,
      },
      {
        title: "Cómo elegir la talla de bicicleta sin complicarte",
        excerpt:
          "Una guía sencilla para acertar con la talla de tu bicicleta y ganar comodidad desde el primer kilómetro.",
        badges: "Guía, Comodidad",
        status: "published",
        imageKey: "post-talla",
        cta_url: "/contacto",
        cta_label: "Pide cita",
        content: `Elegir la talla correcta es la decisión más importante cuando compras una bicicleta. Una bici bonita pero mal ajustada acaba cansando la espalda, las rodillas y las ganas de salir. La buena noticia es que no hace falta ser experto para acercarse a la talla adecuada: con unas medidas básicas y una prueba tranquila es suficiente.

## Empieza por tu altura y tu entrepierna

Las tablas de tallas de los fabricantes son un buen punto de partida. Mide tu altura total y también la entrepierna, que es la distancia desde el suelo hasta la ingle descalzo. La entrepierna manda más que la altura, porque determina cuánto cuadro necesitas para apoyar los pies con seguridad.

## Piensa en el uso que le darás

No es lo mismo una bici para ir al trabajo que una para rutas largas. Para ciudad suele sentar bien una postura algo más erguida, que da visibilidad y comodidad. Para recorridos deportivos se busca una posición más estirada. La talla puede ser la misma, pero el ajuste del sillín y el manillar cambia mucho la sensación.

## Prueba la bici de verdad

Si puedes, sube a la bicicleta y da unas pedaladas. Debes poder estirar la pierna casi por completo en el punto bajo del pedaleo, sin bloquear la rodilla. El manillar tiene que quedar a una distancia que no te obligue a encoger los hombros. Si dudas entre dos tallas, la más pequeña suele ser más fácil de ajustar.

## Ajustes que marcan la diferencia

Una talla correcta se remata con pequeños ajustes: la altura del sillín, su posición hacia delante o atrás y la inclinación del manillar. Estos detalles parecen menores, pero son los que convierten una bici correcta en una bici cómoda.

## Cuando conviene pedir ayuda

Si tienes molestias al rodar o no terminas de ver clara la geometría, un taller puede tomarte medidas y ajustar la bici a tu cuerpo. Es una forma rápida de evitar dolores y de disfrutar más cada salida.

En Bicicletas Ondina (una tienda de demostración en Puerto Ondina) nos gusta resolver estas dudas con calma. Si quieres que revisemos la talla y el ajuste de tu bici, estaremos encantados de ayudarte.`,
      },
      {
        title: "Cuidados de la batería de una bici eléctrica en el día a día",
        excerpt:
          "Hábitos fáciles para cuidar la batería de tu bici eléctrica y mantener su autonomía durante más tiempo.",
        badges: "Eléctricas, Batería",
        status: "published",
        imageKey: "post-bateria",
        content: `La batería es el corazón de una bicicleta eléctrica y también uno de sus componentes más delicados. No necesita mimos complicados, pero sí unos hábitos constantes. Cuidarla bien se nota en la autonomía y en la vida útil, dos cosas que agradeces cada vez que sales a rodar.

## Evita los extremos de carga

A las baterías de litio no les gusta vivir al cero ni al cien por cien todo el tiempo. Para el día a día, lo ideal es moverte entre un 20 % y un 80 % de carga. Si vas a hacer una salida larga, cárgala completa sin problema, pero no hace falta dejarla enchufada siempre por rutina.

## Guárdala a buena temperatura

El frío intenso y el calor fuerte castigan la batería. Procura guardarla en un lugar seco y templado, sobre todo en verano y en invierno. Si dejas la bici en un trastero muy frío, puedes sacar la batería y guardarla en casa. Es un gesto pequeño que marca la diferencia.

## Carga con calma

Usa siempre el cargador recomendado por el fabricante y evita chapuzas con adaptadores dudosos. Cargar la batería en una superficie estable y ventilada es lo más seguro. Si notas que se calienta en exceso o tarda mucho más de lo habitual, conviene revisarla.

## No la dejes descargada meses

Si vas a estar una temporada sin usar la bici, deja la batería a media carga y compruébala de vez en cuando. Una batería olvidada al cero puede perder capacidad y, en el peor caso, no volver a arrancar. Un recordatorio en el calendario basta para evitarlo.

## Limpieza y conexiones

La batería no se lleva bien con los chorros de agua directos. Límpiala con un paño seco o ligeramente húmedo y revisa que los contactos estén limpios y secos antes de colocarla. Si ves polvo o humedad, sécalo con suavidad.

## Cuándo pedir una revisión

Si la autonomía baja de golpe, la carga se vuelve irregular o la bici muestra errores en la pantalla, es momento de pasar por el taller. Una diagnosis a tiempo evita sustos mayores y te ayuda a saber si el problema está en la batería o en otro componente.`,
      },
      {
        title: "Una ruta tranquila por la costa de Puerto Ondina",
        excerpt:
          "Un paseo ficticio en bicicleta por la costa de Puerto Ondina, pensado para rodar sin prisas y disfrutar del paisaje.",
        badges: "Ruta, Ocio",
        status: "published",
        imageKey: "post-ruta",
        content: `Puerto Ondina no aparece en los mapas porque es un lugar inventado, pero nos sirve para imaginar la clase de salida en bici que a casi todo el mundo le apetece: tranquila, cerca del mar y con paradas para mirar alrededor. Esta ruta es una propuesta ficticia, pensada para inspirar un paseo real por tu propia costa.

## Salida desde el paseo del faro

La ruta empieza en el paseo del faro, una avenida llana con brisa suave y sitio de sobra para rodar sin agobios. Es un buen punto para ajustar el sillín, comprobar los frenos y empezar a pedalear con calma. Si vas acompañado, aquí es fácil mantener el ritmo del grupo.

## El tramo de las dunas

Después de unos kilómetros aparece un carril que bordea unas dunas bajas y algún pinar. El firme es cómodo y el paisaje cambia lo justo para que el paseo no se haga monótono. Es el lugar perfecto para subir una marcha y dejar que las piernas se calienten sin esfuerzo.

## Parada en el mercado viejo

A mitad de camino conviene bajarse de la bici y estirar un poco. El mercado viejo de Puerto Ondina, por supuesto imaginario, sería ese sitio donde parar a beber agua y comer algo ligero. En una ruta real, cualquier plaza o fuente cumple la misma función: descansar también forma parte de pedalear.

## La vuelta por la costanera

La vuelta recorre la costanera, con el mar a un lado y terrazas al otro. Es un tramo para ir despacio, saludar y disfrutar del camino. Si el viento sopla de cara, mejor tomárselo con humor y bajar el ritmo.

## Antes de salir

Aunque la ruta sea suave, conviene llevar la bici a punto: ruedas con presión, frenos firmes y luces cargadas si vas a volver al atardecer. Un casco cómodo y una botella de agua completan el plan.

Este recorrido es un ejemplo ficticio creado para esta web de demostración. Lo importante es la idea: una bicicleta en buen estado y una ruta sencilla pueden convertir una tarde cualquiera en un pequeño viaje.`,
      },
    ],
  },
  de: {
    texts: {
      sector: "Fahrradwerkstatt und Fahrradladen",
      biz_hours: "Mo–Fr 9:30–19:30 · Sa 10–14",
      page_index_title: "Ihr Fahrrad, *startklar*",
      page_index_subtitle: "Werkstatt und Laden im Viertel in Puerto Ondina",
      page_index_desc:
        "Bei Bicicletas Ondina kümmern wir uns um Ihr Fahrrad, als wäre es unser eigenes. Wir sind eine Werkstatt und ein Laden im Viertel in Puerto Ondina, wo Sie Ihr Rad reparieren lassen, einen Rundum-Check vereinbaren oder die nächste Begleiterin für Ihre Touren finden können.\n\nWir arbeiten mit Stadt-, Mountain- und E-Bikes und erklären jede Reparatur in Ruhe, damit Sie mit gutem Gefühl wieder aufs Rad steigen. Dies ist eine Demo-Website eines fiktiven Unternehmens, erstellt, um zu zeigen, wie eine vollständige Website aussieht.",
      page_index_highlights:
        "Reparaturen am selben Tag bei häufigen Defekten\nTeile und Zubehör für jeden Tag\nPersönliche Beratung ohne Eile",
      page_index_body:
        "## Eine Werkstatt, der Sie vertrauen\n\nWir glauben, dass ein gutes Fahrrad keine Umwege braucht, sondern nur ehrliche Pflege zur richtigen Zeit. Deshalb prüfen wir jedes Rad sorgfältig und sagen Ihnen, was jetzt nötig ist und was noch warten kann.",
      page_quienes_title: "Wer wir *sind*",
      page_quienes_subtitle: "Eine kleine Werkstatt mit Lust aufs Fahren",
      page_quienes_desc:
        "Bicicletas Ondina entstand als Werkstatt im Viertel für Menschen, die das Fahrrad jeden Tag benutzen. Uns leitet eine einfache Idee: Jede und jeder soll mit einem sicheren, gut eingestellten Fahrrad losfahren können.\n\n### Die Werkstatt\n\nWir reparieren und warten Fahrräder aller Art, vom Stadtrad für jeden Morgen bis zum Mountainbike fürs Wochenende. Wir arbeiten gern in Ruhe, wenn es nötig ist, und suchen die praktischste Lösung.\n\n### Der Laden\n\nWir wählen nützliches und robustes Zubehör aus: Licht, Helme, Schlösser und Ersatzteile, die im Alltag wirklich helfen. Wenn Sie unsicher sind, beraten wir Sie unkompliziert.\n\n### Das Viertel\n\nPuerto Ondina ist ein erfundener Ort, aber der Gedanke dahinter ist echt: ein Geschäft in der Nähe, in dem man Sie kennt und sich Zeit für Sie nimmt.\n\n> Man hat mir den Defekt verständlich erklärt, und das Rad war wie neu.\n\n— eine Kundin aus dem Viertel\n\n*Diese Seite beschreibt ein fiktives Unternehmen, das ausschließlich zu Demonstrationszwecken erstellt wurde.*",
      page_servicios_title: "Unsere *Leistungen*",
      page_servicios_subtitle: "Alles, was Ihr Fahrrad braucht",
      page_servicios_desc:
        "## Reparatur\n\nWir beheben Reifenpannen, Bremsen, Schaltungen und jeden Defekt, der Sie zu Fuß zurücklässt. Wir sehen uns das Rad gemeinsam mit Ihnen an, bevor wir anfangen, damit Sie wissen, was wir tun.\n\n### Alltagsdefekte\n\nPannen, Ketten, Bremsbeläge und schnelle Einstellungen, damit Sie so bald wie möglich wieder fahren.\n\n### Gründliche Reparaturen\n\nWenn ein Problem mehr Zeit braucht, bauen wir aus, prüfen und setzen jedes Teil wieder an seinen Platz.\n\n## Inspektion\n\nEin kompletter Check, damit das Rad geschmeidig läuft: Schrauben nachziehen, Bremsen und Schaltung einstellen, wichtige Stellen schmieren.\n\n### Sicherheitscheck\n\nWir prüfen Bremsen, Räder und Lenkung, damit Sie entspannt durch die Stadt fahren.\n\n## E-Bikes\n\nWir kümmern uns auch um E-Bikes: Systemcheck, grundlegende Diagnose und Tipps, wie Sie die Lebensdauer des Akkus verlängern.\n\n### Akkupflege\n\nWir beraten Sie zu Laden, Lagerung und Gewohnheiten, die die Reichweite erhalten.\n\n## Verleih\n\nWenn Sie eine Runde entlang der erfundenen Küste von Puerto Ondina drehen möchten, stehen Ausflugsräder für Sie bereit.\n\n### Ausflug oder Besorgung\n\nVerleih stunden- oder tageweise, mit Helm und Schloss inklusive, damit Sie sich nur ums Genießen kümmern müssen.\n\n## Häufige Fragen\n\n### Wie lange dauert eine einfache Reparatur?\n\nHäufige Defekte wie eine Reifenpanne oder eine Bremseinstellung sind je nach Auslastung der Werkstatt meist am selben Tag erledigt.\n\n### Arbeiten Sie auch mit E-Bikes?\n\nJa. Wir übernehmen Wartung und grundlegende Checks von E-Bikes und beraten Sie zur Akkupflege.\n\n### Brauche ich einen Termin?\n\nFür eine komplette Inspektion ist eine kurze Voranmeldung besser; bei kleinen Defekten können Sie einfach in der Werkstatt vorbeikommen.\n\n### Ist diese Website ein echtes Unternehmen?\n\nNein. Bicicletas Ondina ist ein fiktives Unternehmen, und diese Website dient ausschließlich als Demonstration der Plattform.",
      page_contacto_title: "Sprechen wir über Ihr *Fahrrad*",
      page_contacto_subtitle: "Wir sind in Puerto Ondina, einem erfundenen und sehr fahrradfreundlichen Viertel",
      page_contacto_desc:
        "Kommen Sie in die Werkstatt oder schreiben Sie uns und erzählen Sie, was Ihr Fahrrad braucht. Wir sind montags bis freitags von 9:30 bis 19:30 Uhr und samstags von 10 bis 14 Uhr für Sie da.\n\nSie erreichen uns telefonisch oder per E-Mail an hola@example.com. Wir antworten so nahbar, wie wir eine Schaltung einstellen: ohne Eile und mit klaren Worten.\n\n*Hinweis: Dies ist eine Demo-Website. Bicicletas Ondina ist ein fiktives Unternehmen, und die Kontaktdaten gehören zu keinem realen Betrieb.*",
      page_blog_title: "Der *Ondina*-Blog",
      page_blog_subtitle: "Einfache Tipps für mehr Freude am Fahrrad",
      servicios_blocks: '{"overview":["refresh","shield","rocket","compass"]}',
    },
    imageAlts: {
      page_index_image: "Abstrakte Illustration eines Fahrradrads in Blautönen",
      page_quienes_image: "Abstrakte Illustration einer Werkstatt mit Werkzeug",
      page_servicios_image: "Abstrakte Illustration einer Fahrradkette",
      page_contacto_image: "Abstrakte Illustration einer Karte der Küste",
    },
    posts: [
      {
        translates: "Mantenimiento básico en casa: cinco hábitos que alargan la vida de tu bici",
        title: "Einfache Pflege zu Hause: fünf Gewohnheiten für ein langes Fahrradleben",
        excerpt:
          "Fünf einfache Handgriffe, mit denen Sie Ihr Fahrrad zu Hause pflegen und kleine Probleme früh erkennen.",
        badges: "Pflege, Tipps",
        imageAlt: "Illustration von Fahrradwerkzeug",
        content: `Die Pflege zu Hause braucht keine Werkstatt voller Werkzeug. Mit ein paar einfachen Gewohnheiten verlängern Sie das Leben der Bauteile und fahren vor allem sicherer. Der Schlüssel liegt darin, das Rad regelmäßig anzusehen und kleine Warnzeichen zu beachten, bevor daraus Defekte werden.

## Putzen, ohne es zu übertreiben

Ein sauberes Rad zeigt Verschleiß besser und verhindert, dass Schmutz wie Schmirgel auf der Kette wirkt. Eine gründliche Wäsche jede Woche ist nicht nötig: Ein feuchtes Tuch über den Rahmen und eine Reinigung des Antriebs, wenn sich schwarzer Schmierstoff sammelt, reichen. Trocknen Sie danach Schrauben und Kette gut ab, damit kein Rost entsteht.

## Prüfen Sie den Reifendruck

Mit weichen Reifen steigt die Pannenanfälligkeit, und das Treten fällt schwerer. Prüfen Sie den Druck alle paar Tage mit einer Pumpe mit Manometer und halten Sie sich an den Bereich, der auf der Reifenflanke steht. Sie werden den Unterschied schon beim ersten Tritt merken.

## Hören Sie auf die Geräusche

Knirschen und Klappern sind die Art, wie ein Fahrrad um Aufmerksamkeit bittet. Ein Geräusch beim Treten kann eine lockere Schraube sein; ein ständiges Schleifen ein schlecht ausgerichteter Bremsbelag. Kein Grund zur Panik, aber es lohnt sich, die Ursache zu finden und bei Unsicherheit in die Werkstatt zu kommen.

## Schmieren Sie die Kette mit Maß

Die Kette leistet viel und freut sich ab und zu über einen Tropfen Schmierstoff pro Glied. Nehmen Sie wenig, drehen Sie die Pedale rückwärts und wischen Sie den Überschuss mit einem Tuch ab. Mehr Öl bedeutet nicht mehr Schutz: Der Rest zieht nur Staub an.

## Ziehen Sie das Wichtige fest

Prüfen Sie vor der Fahrt mit der Hand, ob die Räder fest sitzen und der Lenker sich nicht bewegt. Zehn Sekunden, die manche Überraschung ersparen. Bei Schrauben mit vorgeschriebenem Drehmoment, etwa an der Sattelstütze, greifen Sie besser zum Drehmomentschlüssel oder überlassen es der Werkstatt.

## Häufige Fragen

### Wie oft sollte ich die Kette reinigen?

Das hängt von Nutzung und Wetter ab, aber ein guter Anhaltspunkt ist, alle zwei Wochen einen Blick darauf zu werfen und sie zu reinigen, wenn sie trocken oder schmutzig aussieht. Nach Fahrten im Regen lohnt sich eine Kontrolle.

### Kann ich alle Einstellungen selbst vornehmen?

Die grundlegenden ja, etwa den Reifendruck oder das Schmieren. Wenn die Bremsen ungleich greifen oder die Schaltung springt, ist es sicherer, das Rad in einer Werkstatt richtig einstellen zu lassen.`,
      },
      {
        translates: "Cómo elegir la talla de bicicleta sin complicarte",
        title: "Die richtige Fahrradgröße wählen, ganz ohne Kopfzerbrechen",
        excerpt:
          "Ein einfacher Leitfaden, um die passende Rahmengröße zu finden und vom ersten Kilometer an bequem zu fahren.",
        badges: "Ratgeber, Komfort",
        imageAlt: "Illustration eines Rads und eines Fahrradrahmens",
        cta_label: "Termin vereinbaren",
        content: `Die richtige Größe ist die wichtigste Entscheidung beim Fahrradkauf. Ein schönes, aber schlecht eingestelltes Rad belastet am Ende Rücken, Knie und die Lust am Fahren. Die gute Nachricht: Man muss kein Profi sein, um die passende Größe zu finden. Ein paar Grundmaße und eine ruhige Probefahrt genügen.

## Beginnen Sie mit Körpergröße und Schrittlänge

Die Größentabellen der Hersteller sind ein guter Ausgangspunkt. Messen Sie Ihre Gesamtgröße und die Schrittlänge, also den Abstand vom Boden bis zum Schritt ohne Schuhe. Die Schrittlänge ist wichtiger als die Körpergröße, weil sie bestimmt, wie viel Rahmen Sie brauchen, um sicher mit den Füßen abzustellen.

## Denken Sie an den Einsatzzweck

Ein Rad für den Arbeitsweg ist nicht dasselbe wie eines für lange Touren. In der Stadt tut eine etwas aufrechtere Haltung gut, die Sicht und Komfort bringt. Für sportliche Strecken sucht man eine gestrecktere Position. Die Größe kann dieselbe sein, doch Sattel- und Lenkereinstellung verändern das Gefühl stark.

## Probieren Sie das Rad wirklich aus

Wenn es möglich ist, setzen Sie sich auf das Rad und treten Sie ein paar Mal. Im tiefsten Punkt des Tritts sollten Sie das Bein fast ganz strecken können, ohne das Knie zu blockieren. Der Lenker muss so nah sein, dass Sie die Schultern nicht hochziehen müssen. Bei zwei Größen ist die kleinere meist leichter einzustellen.

## Einstellungen, die den Unterschied machen

Eine passende Größe wird durch kleine Anpassungen abgerundet: die Sattelhöhe, ihre Position nach vorn oder hinten und die Neigung des Lenkers. Diese Details wirken gering, machen aber aus einem richtigen Rad ein bequemes Rad.

## Wann Hilfe sinnvoll ist

Wenn Sie beim Fahren Beschwerden haben oder mit der Geometrie nicht weiterkommen, kann eine Werkstatt Ihre Maße nehmen und das Rad auf Ihren Körper einstellen. Das erspart Schmerzen und macht jede Ausfahrt schöner.

Bei Bicicletas Ondina (einem Demo-Laden in Puerto Ondina) lösen wir solche Fragen gern in Ruhe. Wenn Sie Größe und Einstellung Ihres Rads prüfen lassen möchten, sind wir gern für Sie da.`,
      },
      {
        translates: "Cuidados de la batería de una bici eléctrica en el día a día",
        title: "So pflegen Sie den Akku eines E-Bikes im Alltag",
        excerpt:
          "Einfache Gewohnheiten, mit denen Sie den Akku Ihres E-Bikes schonen und die Reichweite länger erhalten.",
        badges: "E-Bikes, Akku",
        imageAlt: "Illustration eines Akkus mit sanften Strahlen",
        content: `Der Akku ist das Herz eines E-Bikes und zugleich eines seiner empfindlichsten Bauteile. Er braucht keine aufwendige Pflege, aber stetige Gewohnheiten. Gute Pflege zeigt sich an der Reichweite und an der Lebensdauer — zwei Dinge, die Sie bei jeder Ausfahrt schätzen.

## Vermeiden Sie die Extreme beim Laden

Lithium-Akkus mögen es nicht, ständig bei null oder bei hundert Prozent zu stehen. Im Alltag ist es ideal, sich zwischen 20 und 80 Prozent Ladezustand zu bewegen. Für eine lange Tour laden Sie ruhig voll, aber es ist nicht nötig, das Rad aus Routine immer am Kabel zu lassen.

## Lagern Sie den Akku bei guter Temperatur

Starke Kälte und große Hitze setzen dem Akku zu. Lagern Sie ihn möglichst trocken und temperiert, besonders im Sommer und im Winter. Wenn das Rad in einem sehr kalten Abstellraum steht, können Sie den Akku abnehmen und zu Hause aufbewahren. Eine kleine Geste mit großer Wirkung.

## Laden Sie in Ruhe

Nutzen Sie immer das vom Hersteller empfohlene Ladegerät und vermeiden Sie Bastellösungen mit zweifelhaften Adaptern. Am sichersten laden Sie den Akku auf einer stabilen, gut belüfteten Fläche. Wenn er sich stark erwärmt oder deutlich länger als gewohnt braucht, lohnt sich eine Prüfung.

## Lassen Sie ihn nicht monatelang entladen

Wenn Sie das Rad eine Weile nicht nutzen, lagern Sie den Akku bei halber Ladung und prüfen ihn ab und zu. Ein vergessener Akku bei null kann an Kapazität verlieren und im schlimmsten Fall nicht mehr anspringen. Eine Erinnerung im Kalender genügt, um das zu vermeiden.

## Reinigung und Kontakte

Der Akku verträgt keine direkten Wasserstrahlen. Reinigen Sie ihn mit einem trockenen oder leicht feuchten Tuch und prüfen Sie vor dem Einsetzen, ob die Kontakte sauber und trocken sind. Staub oder Feuchtigkeit wischen Sie vorsichtig ab.

## Wann ein Check sinnvoll ist

Wenn die Reichweite plötzlich sinkt, das Laden unregelmäßig wird oder das Rad Fehler im Display zeigt, ist es Zeit für die Werkstatt. Eine rechtzeitige Diagnose erspart größere Überraschungen und zeigt, ob das Problem am Akku oder an einem anderen Bauteil liegt.`,
      },
      {
        translates: "Una ruta tranquila por la costa de Puerto Ondina",
        title: "Eine entspannte Runde entlang der Küste von Puerto Ondina",
        excerpt:
          "Ein erfundener Ausflug mit dem Fahrrad entlang der Küste von Puerto Ondina, gedacht zum ruhigen Fahren und Genießen.",
        badges: "Tour, Freizeit",
        imageAlt: "Illustration einer Sonne über einer Küstenstrecke",
        content: `Puerto Ondina steht auf keiner Karte, weil es ein erfundener Ort ist, aber er hilft uns, uns die Art von Ausfahrt vorzustellen, die fast allen gefällt: ruhig, nah am Meer und mit Pausen zum Umschauen. Diese Route ist ein fiktiver Vorschlag, gedacht als Anregung für einen echten Ausflug an Ihrer eigenen Küste.

## Start an der Leuchtturmpromenade

Die Route beginnt an der Leuchtturmpromenade, einer flachen Allee mit sanfter Brise und reichlich Platz zum entspannten Fahren. Ein guter Ort, um den Sattel einzustellen, die Bremsen zu prüfen und ruhig loszutreten. Wenn Sie zu mehreren unterwegs sind, lässt sich hier leicht ein gemeinsames Tempo halten.

## Der Abschnitt an den Dünen

Nach ein paar Kilometern kommt ein Weg, der an niedrigen Dünen und einem kleinen Pinienwald entlangführt. Der Belag ist angenehm, und die Landschaft ändert sich gerade genug, damit die Fahrt nicht monoton wird. Der perfekte Ort, um einen Gang höher zu schalten und die Beine warm werden zu lassen.

## Pause am alten Markt

Auf halber Strecke lohnt es sich, abzusteigen und sich ein wenig zu strecken. Der alte Markt von Puerto Ondina, natürlich ebenfalls erfunden, wäre der Ort für eine Pause mit Wasser und einem leichten Snack. Auf einer echten Route erfüllt jeder Platz oder Brunnen denselben Zweck: Ausruhen gehört zum Radfahren dazu.

## Zurück über die Uferstraße

Der Rückweg führt über die Uferstraße, mit dem Meer auf der einen und den Terrassen auf der anderen Seite. Ein Abschnitt, um langsam zu fahren, zu grüßen und den Weg zu genießen. Wenn der Wind von vorn kommt, nimmt man es am besten mit Humor und wird etwas langsamer.

## Vor der Abfahrt

Auch wenn die Route leicht ist, sollte das Rad in Ordnung sein: Reifen mit Druck, feste Bremsen und geladene Lichter, wenn Sie am Abend zurückkommen. Ein bequemer Helm und eine Wasserflasche runden den Plan ab.

Diese Strecke ist ein fiktives Beispiel, das für diese Demo-Website erstellt wurde. Wichtig ist die Idee: Ein Fahrrad in gutem Zustand und eine einfache Route können aus einem beliebigen Nachmittag eine kleine Reise machen.`,
      },
    ],
  },
  en: {
    texts: {
      sector: "Bike workshop and shop",
      biz_hours: "Mon–Fri 9:30–19:30 · Sat 10–14",
      page_index_title: "Your bike, *ready to go*",
      page_index_subtitle: "A neighbourhood workshop and shop in Puerto Ondina",
      page_index_desc:
        "At Bicicletas Ondina we look after your bike as if it were our own. We are a neighbourhood workshop and shop in Puerto Ondina, where you can bring your bike in for a repair, book a full service or find your next companion for the road.\n\nWe work on city, mountain and electric bikes, and we like to explain every job calmly so you leave pedalling with confidence. This is a demo website for a fictitious business, created to show what a complete site looks like.",
      page_index_highlights:
        "Same-day repairs for common faults\nParts and accessories for everyday riding\nFriendly advice, with no rush",
      page_index_body:
        "## A workshop you can trust\n\nWe believe a good bike needs no complications, just honest maintenance at the right time. That is why we check every bike carefully and tell you what needs doing now and what can wait.",
      page_quienes_title: "Who we *are*",
      page_quienes_subtitle: "A small workshop that loves to ride",
      page_quienes_desc:
        "Bicicletas Ondina began as a neighbourhood workshop for people who use a bike every day. One simple idea drives us: anyone should be able to set off on a safe, well-adjusted bike.\n\n### The workshop\n\nWe repair and adjust bikes of every kind, from the city bike of the morning commute to the mountain bike of the weekend. We like to work slowly when it matters and to find the most practical solution.\n\n### The shop\n\nWe choose useful, sturdy accessories: lights, helmets, locks and spare parts that genuinely help day to day. If you are unsure, we will help you decide without any fuss.\n\n### The neighbourhood\n\nPuerto Ondina is an invented place, but the spirit is real: a local shop where people know you and take their time with you.\n\n> They explained the fault clearly and the bike came back like new.\n\n— a customer from the neighbourhood\n\n*This page describes a fictitious business created for demonstration only.*",
      page_servicios_title: "Our *services*",
      page_servicios_subtitle: "Everything your bike needs",
      page_servicios_desc:
        "## Repairs\n\nWe fix punctures, brakes, gears and any fault that leaves you on foot. We look over the bike with you before we start, so you know what we are going to do.\n\n### Everyday faults\n\nPunctures, chains, brake pads and quick adjustments, so you are back riding as soon as possible.\n\n### Thorough repairs\n\nWhen a problem needs more time, we strip it down, check it over and put every part back where it belongs.\n\n## Servicing\n\nA full check to keep the bike running smoothly: tightening bolts, adjusting brakes and gears, and greasing the key points.\n\n### Safety check\n\nWe check the brakes, wheels and steering so you can pedal around town with peace of mind.\n\n## E-bikes\n\nWe look after electric bikes too: a system check, a basic diagnosis and advice on making the battery last longer.\n\n### Battery care\n\nWe advise you on charging, storage and the habits that help preserve your range.\n\n## Hire\n\nIf you fancy a ride along the imaginary coast of Puerto Ondina, we have leisure bikes ready to go.\n\n### A ride or an errand\n\nHire by the hour or by the day, helmet and lock included, so all you have to think about is enjoying it.\n\n## Frequently asked questions\n\n### How long does a simple repair take?\n\nCommon faults such as a puncture or a brake adjustment are usually done the same day, depending on how busy the workshop is.\n\n### Do you work on e-bikes?\n\nYes. We service and carry out basic checks on e-bikes, and we can advise you on battery care.\n\n### Do I need an appointment?\n\nFor a full service it is better to book ahead, but for small repairs you can just come into the workshop.\n\n### Is this website a real business?\n\nNo. Bicicletas Ondina is a fictitious business, and this website exists purely as a demonstration of the platform.",
      page_contacto_title: "Let's talk about your *bike*",
      page_contacto_subtitle: "We are in Puerto Ondina, a made-up neighbourhood that loves cycling",
      page_contacto_desc:
        "Come into the workshop or write to us and tell us what your bike needs. We are here Monday to Friday from 9:30 to 19:30 and on Saturdays from 10 to 14.\n\nYou can call us or email hola@example.com. We will answer as warmly as we adjust a gear: without haste and with clear words.\n\n*Please note: this is a demo website. Bicicletas Ondina is a fictitious business, and the contact details do not belong to a real company.*",
      page_blog_title: "The *Ondina* blog",
      page_blog_subtitle: "Simple tips to enjoy your bike more",
      servicios_blocks: '{"overview":["refresh","shield","rocket","compass"]}',
    },
    imageAlts: {
      page_index_image: "Abstract illustration of a bicycle wheel in blue tones",
      page_quienes_image: "Abstract illustration of a workshop with tools",
      page_servicios_image: "Abstract illustration of a bicycle chain",
      page_contacto_image: "Abstract illustration of a coastal map",
    },
    posts: [
      {
        translates: "Mantenimiento básico en casa: cinco hábitos que alargan la vida de tu bici",
        title: "Everyday bike care at home: five habits that make your bike last longer",
        excerpt:
          "Five simple habits to look after your bike at home and catch small problems early.",
        badges: "Maintenance, Tips",
        imageAlt: "Illustration of bicycle tools",
        content: `Looking after a bike at home does not need a workshop full of tools. A few simple habits can make the parts last longer and, above all, help you ride more safely. The key is to check the bike regularly and deal with the small warnings before they turn into breakdowns.

## Clean without overdoing it

A clean bike shows wear more clearly and stops dirt acting like sandpaper on the chain. There is no need for a deep wash every week: a damp cloth over the frame and a clean of the drivetrain when it collects black grease are enough. Dry the bolts and the chain afterwards so no rust appears.

## Check your tyre pressure

Riding on soft tyres means more punctures and harder pedalling. Check the pressure every few days with a pump that has a gauge and stay within the range printed on the side of the tyre. You will feel the difference on the very first pedal stroke.

## Listen to the noises

Creaks and clicks are how a bike asks for attention. A sound while pedalling can be a loose bolt; a constant rub can be a badly centred brake pad. No need to panic, but it is worth finding the noise, and if the cause is unclear, coming to the workshop.

## Oil the chain in moderation

The chain works hard and appreciates a drop of lubricant on each link now and then. Use a little, turn the pedals backwards and wipe off the excess with a cloth. More oil does not mean more protection: the surplus only attracts dust.

## Tighten what matters

Before you set off, check by hand that the wheels are firmly closed and the handlebars do not move. It is a ten-second habit that prevents nasty surprises. For bolts with a specified torque, such as those on the seat post, it is better to use a torque wrench or leave it to the workshop.

## Frequently asked questions

### How often should I clean the chain?

It depends on use and weather, but a good rule of thumb is to look at it every two weeks and clean it when it looks dry or dirty. If you ride in the rain, check it when you get back.

### Can I make all the adjustments myself?

The basic ones, yes, such as tyre pressure or lubrication. If you notice the brakes not pulling evenly or the gears skipping, it is safest to let a workshop set it up properly.`,
      },
      {
        translates: "Cómo elegir la talla de bicicleta sin complicarte",
        title: "How to choose the right bike size without the fuss",
        excerpt:
          "A simple guide to getting your bike size right and feeling comfortable from the first mile.",
        badges: "Guide, Comfort",
        imageAlt: "Illustration of a wheel and a bike frame",
        cta_label: "Book a slot",
        content: `Getting the size right is the most important decision when you buy a bike. A good-looking bike that fits badly ends up tiring your back, your knees and your appetite for riding. The good news is that you do not need to be an expert to get close to the right size: a few basic measurements and a calm test ride are enough.

## Start with your height and your inside leg

Manufacturers' size charts are a good starting point. Measure your full height and also your inside leg, the distance from the floor to your groin with no shoes on. The inside leg matters more than your height, because it decides how much frame you need to put your feet down safely.

## Think about how you will use it

A bike for the commute is not the same as one for long rides. Around town, a slightly more upright posture tends to work well, giving you visibility and comfort. For sportier journeys you want a longer, more stretched position. The size can be the same, but the saddle and handlebar setup changes the feel a great deal.

## Try the bike for real

If you can, get on the bike and pedal a few times. You should be able to almost straighten your leg at the bottom of the pedal stroke without locking the knee. The handlebars should be close enough that you do not have to hunch your shoulders. If you are torn between two sizes, the smaller one is usually easier to adjust.

## Adjustments that make the difference

The right size is finished off with small adjustments: saddle height, its position forwards or backwards, and the tilt of the handlebars. These details look minor, but they are what turn a correct bike into a comfortable one.

## When it helps to ask

If you feel discomfort while riding or cannot make sense of the geometry, a workshop can take your measurements and set the bike up for your body. It is a quick way to avoid aches and enjoy every ride more.

At Bicicletas Ondina (a demo shop in Puerto Ondina) we like to work through these questions calmly. If you would like us to check your bike's size and setup, we will be glad to help.`,
      },
      {
        translates: "Cuidados de la batería de una bici eléctrica en el día a día",
        title: "Looking after an e-bike battery day to day",
        excerpt:
          "Easy habits to take care of your e-bike battery and keep its range for longer.",
        badges: "E-bikes, Battery",
        imageAlt: "Illustration of a battery with soft rays",
        content: `The battery is the heart of an e-bike and also one of its most delicate parts. It does not need complicated care, but it does need steady habits. Looking after it well shows in the range and in its working life, two things you appreciate every time you go out.

## Avoid the charging extremes

Lithium batteries do not like living at zero or at one hundred per cent all the time. Day to day, the ideal is to move between 20 and 80 per cent charge. If you are heading out on a long ride, charge it fully without worry, but there is no need to leave it plugged in out of routine.

## Store it at a good temperature

Intense cold and strong heat are hard on the battery. Try to store it somewhere dry and mild, especially in summer and winter. If you leave the bike in a very cold shed, you can take the battery off and keep it at home. It is a small gesture that makes a difference.

## Charge calmly

Always use the charger the manufacturer recommends and avoid makeshift setups with dubious adapters. Charging on a stable, well-ventilated surface is safest. If you notice it getting very hot or taking much longer than usual, it is worth having it checked.

## Do not leave it flat for months

If you will not be using the bike for a while, leave the battery at half charge and check it now and then. A battery forgotten at zero can lose capacity and, in the worst case, refuse to start again. A reminder in the calendar is enough to prevent it.

## Cleaning and connections

The battery does not take kindly to direct jets of water. Clean it with a dry or slightly damp cloth and check that the contacts are clean and dry before fitting it. If you see dust or moisture, wipe it gently.

## When to ask for a check

If the range drops suddenly, charging becomes erratic or the bike shows errors on the display, it is time to visit the workshop. A timely diagnosis prevents bigger surprises and helps you find out whether the problem is the battery or another part.`,
      },
      {
        translates: "Una ruta tranquila por la costa de Puerto Ondina",
        title: "A gentle ride along the coast of Puerto Ondina",
        excerpt:
          "A made-up bike ride along the coast of Puerto Ondina, made for easy pedalling and enjoying the view.",
        badges: "Route, Leisure",
        imageAlt: "Illustration of the sun over a coastal route",
        content: `Puerto Ondina does not appear on any map because it is a made-up place, but it helps us picture the kind of ride almost everyone fancies: calm, close to the sea and with stops to look around. This route is a fictional suggestion, meant to inspire a real ride along your own coast.

## Setting off from the lighthouse promenade

The route starts on the lighthouse promenade, a flat avenue with a gentle breeze and plenty of room to ride without stress. It is a good spot to adjust the saddle, check the brakes and start pedalling calmly. If you are riding with others, it is easy to keep the group's pace here.

## The stretch by the dunes

After a few kilometres a path appears that runs alongside low dunes and a small pine wood. The surface is comfortable and the scenery changes just enough to keep the ride from feeling monotonous. It is the perfect place to shift up a gear and let your legs warm up without effort.

## A stop at the old market

Halfway along it is worth getting off the bike and stretching a little. The old market of Puerto Ondina, imaginary of course, would be the place to stop for water and a light bite. On a real route, any square or fountain does the same job: resting is part of riding too.

## Back along the seafront

The way back follows the seafront, with the sea on one side and the terraces on the other. It is a stretch for going slowly, saying hello and enjoying the road. If the wind is in your face, it is best taken with good humour and a slower pace.

## Before you set off

Even though the route is gentle, it is worth having the bike in order: tyres at pressure, firm brakes and charged lights if you will be back at dusk. A comfortable helmet and a bottle of water complete the plan.

This route is a fictional example created for this demo website. What matters is the idea: a bike in good condition and a simple route can turn any afternoon into a small journey.`,
      },
    ],
  },
};
