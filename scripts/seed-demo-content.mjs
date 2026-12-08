// Demo content for scripts/seed-demo.mjs. Data only, no I/O.
// Another branch is adding DE/EN: when it lands, add `de` and `en` objects
// with the same shape and map them to whatever per-language keys/routes that
// branch introduces — the script selects with --lang. Do not invent
// per-language API keys now.

const BIZ_PHONE = "+44 20 7946 0018"; // Ofcom reserved "drama" number: cannot reach a real person.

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
};
