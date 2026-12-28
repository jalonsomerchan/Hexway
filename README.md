# HexWay

Simulador regional en español. Usa Node 24, npm y Chrome para reproducir las pruebas de navegador.

## Jugar

Ejecuta `npm ci` y `npm run dev`. Abre la dirección de Vite. El menú muestra una red de demostración independiente de las partidas. Elige Desafío o Libre, tamaño y semilla. Cada partida nueva se guarda por separado en IndexedDB bajo el origen del navegador.

- Abre Carreteras con R. Une dos puntos de color situados en el centro de ciudades. Con ratón, arrastra con el botón izquierdo o marca inicio y destino con dos clics izquierdos; retrocede por el trazado para recortarlo. Con el derecho arrastra para mover el mapa en cualquier herramienta. En pantallas táctiles, toca inicio y destino; arrastrar mueve el mapa. La rueda desplaza el catálogo de vías.
- Alterna Directa y Menor coste antes de confirmar. La distancia y el tiempo se estiman sin tráfico. Las vías sobre agua incorporan el coste de puente. Para un cruce a distinto nivel coloca los extremos de la vía elevada o del túnel en superficie, dejando el cruce en el interior.
- Usa la mano para desplazarte, la rueda o dos dedos para ampliar. El minimapa permite saltar de zona. Esc vuelve a navegación. Z deshace, Mayús+Z rehace y Espacio pausa.
- Abre el inspector con I. Pulsa un ramal del esquema para editar su salida. Ver entrada lleva al ramal inverso. Cero carriles bloquea la dirección. Los giros se configuran para quienes llegan desde el lado seleccionado. Los semáforos alternan tres ejes con intervalos de todo rojo.
- En Señales elige una velocidad para pintar límites arrastrando. En Estadísticas selecciona una capa. Demanda indica orígenes con solicitudes fallidas durante la semana. Acceso indica ciudades que ya participaron en viajes completados esa semana.
- El botón de casa guarda y vuelve al menú. Hay guardado periódico y tras editar. El modo libre permite ajustar demanda en Ajustes.
- Para uso sin conexión, sirve `dist` por HTTPS o localhost después de compilar. Carga una vez con conexión para registrar el service worker. El servidor de desarrollo no registra el service worker.

## Curvas, adelantamientos y enlaces

- En **Carreteras → Enlaces de autovía**, escoge una de las ocho tarjetas y toca el mapa. Si hay autovía a dos celdas o menos, se toma su orientación. Usa el giro de 60°, la inversión y los tamaños S, M y L. El verde identifica los tramos del trazado, el ámbar las sustituciones y el rojo los conflictos. El precio de tarjeta es orientativo. El botón de confirmación muestra el coste de la intervención real en el terreno elegido. Deshacer y rehacer tratan el enlace como una operación. Los ramales se editan después con el inspector normal.
- En **Editar tramos** (última herramienta de la barra), elige inicio y fin, arrastra el pincel o selecciona una carretera continua. Si aparecen alternativas, pulsa Ruta para cambiar de recorrido. Las flechas muestran el sentido de ida. Alterna + y − para añadir o quitar vías y usa el botón de nivel para acceder a puentes elevados y túneles. La vista previa muestra hasta seis rutas candidatas. Confirma la propiedad elegida para toda la selección. Las reparaciones se encargan al sistema de obras.
- La línea discontinua permite adelantar cuando hay suficiente recorrido disponible. La maniobra usa el carril contiguo o reserva temporalmente espacio en sentido contrario. El conductor considera el perfil de ambos vehículos, las restricciones, la ocupación y el tiempo para regresar. Se usan índices por tramo y carril, no una comparación de todos los pares.
- Los perfiles de velocidad, aceleración, frenada y longitud están en `config.ts`. El orden de los cuatro primeros perfiles es coche, furgoneta, camión y autobús. Los límites de vía convencional son 90, 80, 70 y 75 km/h y en autovía 120, 110, 90 y 100 km/h. Se añade una variación individual determinista de hasta un 3,5 % por debajo de estos límites.
- `geometry.ts` comparte arcos tangentes, suavizado de pasos alternos y desplazamientos laterales entre el trazado y los vehículos. `paving.ts` genera las bandas de asfalto, arcenes y marcas de las texturas de sector. `passing.ts` evalúa adelantamientos, `interchanges.ts` genera y valida los enlaces y `batch.ts` calcula la selección y sus cambios. Los nuevos controles están en `tools-ui.tsx`.

## Tráfico avanzado

- **Construcción.** En Carreteras, selecciona Secundaria o Nacional y pulsa 1+1 para alternar el perfil de ida y vuelta. El primer número sigue el trazado. Los perfiles ampliados incluyen línea discontinua. Autovía y autopista exigen 2+2 con mediana. Conecta otros tipos mediante Rampa en el sentido del trazado. Usa dos rampas para un acceso bidireccional. Los cruces a distinto nivel conservan nodos separados.
- **Rotondas.** En Estructuras, elige Rotonda y toca una unión de dos o más ramales. Cambia diámetro y carriles, comprueba el importe y confirma. Para modificarla o quitarla vuelve a seleccionarla en el inspector.
- **Carriles.** Elige un ramal en el inspector y abre Carriles y adelantamiento. Tramo completo sigue la misma vía hasta los cruces, cambios de tipo o rotondas. Las salidas de carril se refieren al siguiente hexágono. La línea discontinua permite maniobras condicionadas por la ocupación. El reversible en convencionales crea un carril central y usa una franja diaria. Durante el cambio se cierra el acceso hasta que esté vacío.
- **Incidencias.** En Libre, abre Provocar accidente y selecciona la gravedad. Toca el aviso del mapa o de la esquina superior para consultar el cierre, los servicios y la estimación. Los centros urbanos conectados actúan como bases. La asistencia acorta la duración del bloqueo. El plazo límite garantiza la reapertura incluso si no llega la grúa.
- **Obras.** Elige el alcance en Conservación y obras. La programación nocturna empieza a medianoche. En Ajustes puedes activar el mantenimiento automático, cambiar la frecuencia meteorológica y, en Libre, fijar el tiempo.
- **Información y zonas.** El panel automático evalúa hasta seis conexiones hasta el próximo cruce. El manual recomienda desvío. En Definir zona urbana toca hexágonos con carreteras, ajusta las categorías autorizadas y confirma. Los repartos son furgonetas. Las emergencias quedan exentas de los permisos de la zona.
- **Medición.** Tráfico y estado muestra conteos por sentido, pasos del día y hasta siete días anteriores, espera acumulada y ocupación estimada a partir de los vehículos y la distancia de seguridad. Las muestras se actualizan cada segundo simulado. Las estadísticas regionales permiten filtrar por tipo de vía y elegir una capa.
- **Partidas.** La versión 2 migra partidas antiguas en memoria y las guarda en el siguiente autoguardado. Normaliza las autovías y transforma conexiones antiguas incompatibles en accesos cortos. Los contadores nuevos empiezan a partir de la migración.

## Código y comprobaciones

`world.ts` contiene la geometría y la generación, `roads.ts` la construcción y las rutas dirigidas, `sim.ts` y `worker.ts` el tráfico, `economy.ts` la progresión, `art.ts` y `board.ts` las texturas y la escena de PixiJS, `main.tsx` los controles y la interfaz, `save.ts` la persistencia. Las reglas de carril y los cambios de sección están en `mobility.ts`, los sucesos y la telemetría en `operations.ts`, los retos en `challenges.ts`, las actualizaciones de partidas en `migration.ts` y los paneles en `advanced.tsx`. Los principales parámetros están en `config.ts`.

| Comando | Cobertura |
| --- | --- |
| npm run lint | TypeScript estricto y variables locales sin usar |
| npm test | Geometría, 60 semillas, conectividad, restricciones, fases, niveles, corte de red y prioridad |
| npm run build | Compilación y generación de PWA |
| npm run offline | Recarga sin red en Chrome y arranque de modo libre enorme sobre la compilación |
| npm run smoke | Con el servidor de desarrollo en localhost:5173, construcción, saldo, guardado y recuperación en tres tamaños |
| npm run advanced | Requiere el servidor de desarrollo. Prueba 2+2, marcas, accidente, lluvia, rotonda y persistencia en tres pantallas |
| npm run expansion | Con el servidor de desarrollo, valida el diamante, la edición de tramos y deshacer/rehacer en las tres resoluciones |
| npm run bench | Servidor aislado y Chrome sin interfaz. Escribe benchmark.json |

## Alcance del modelo

La demanda se agrega por ciudad según población y actividad. Las casas son modelos visuales. El crecimiento aumenta la población y el radio hasta un límite. Las rutas usan Dijkstra por conexión dirigida, con asignación de carril en las incorporaciones. Los peatones circulan por aceras y calles peatonales. Los cruces locales usan los pasos disponibles o atraviesan el tramo por su punto medio. Las rotondas reservan sectores angulares desde la entrada hasta la salida. Esta regla es conservadora incluso con dos carriles. Las incorporaciones usan una transición de velocidad en la rampa y selección de carril en el enlace. Las emergencias se despachan desde nodos urbanos. Las zonas de bajas emisiones autorizan por categoría, sin un registro de emisiones por matrícula. Las colas y la separación se modelan por carril, sin un motor de colisiones entre polígonos. Los retos de mejora son bonificaciones opcionales. La detección de alternativa busca un segundo recorrido sin tramos compartidos desde la primera ciudad conectada a otra de la red.

El benchmark mide por separado el paso de simulación y el dibujo en un mapa 256 × 256 con vías paralelas sintéticas y 200 vehículos por vía. Usa 10 pasos de calentamiento y 50 de medida sin demanda adicional. Luego desplaza la cámara 90 fotogramas a 1280 × 800, con posiciones de tráfico fijas reenviadas en cada fotograma. cpuMs incluye preparación y envío de dibujo, sin sincronización explícita de GPU. heapMB mide el heap JS de Chrome, excluye memoria GPU y no representa el consumo total. No es una medición de juego simultáneo con recálculo de rutas ni de dispositivos móviles físicos.

## Expansión regional

Las instalaciones aparecen con el tiempo en suelo edificable próximo a la población: estaciones de servicio, áreas de descanso y centros logísticos. Su marcador ámbar indica que aún requieren una conexión accesible de ida y vuelta; al conectarlas, sus viajes adicionales y retornos transitan físicamente por la red. Los centros logísticos usan camiones. Las instalaciones no necesitan una línea de autobús.

Las horas punta dependen del tipo de ciudad; las ferias y otros eventos atraen tráfico temporalmente. Al seleccionar un coche con zoom suficiente se muestra su ruta, origen y destino. Los semáforos automáticos asignan verdes en cada ciclo de acuerdo con la demanda del ciclo anterior, con verde mínimo y separación roja para todas las fases. Se recalculan rutas de forma limitada según la congestión y los peajes. Un peaje en un ramal cuesta 80 monedas al instalarse, admite tarifas de 1, 2 o 5 monedas y los vehículos motorizados pagan al atravesarlo, con una pequeña espera.

En Nuevo desafío se puede elegir Fundar una región, Red saturada, Corredor logístico o Presupuesto ajustado. Los dos últimos objetivos requieren entregas logísticas o conectar tres poblaciones. Red saturada pide mejorar el tiempo de viaje en un 10 % con dos muestras de al menos diez viajes. Los objetivos conseguidos desbloquean autovías y enlaces, y después túneles y vías elevadas; los modos libres no tienen restricciones. Los guardados anteriores conservan sus desbloqueos.

El panel de Datos incluye las instalaciones, ingresos de peajes y comparación de tiempos antes/después. Las ciudades muestran población, demanda sin atender y destinos de los viajes realizados. Los edificios y marcadores conservan el dibujo vectorial, y el mapa utiliza las texturas por sector originales.

### Seguridad vial

- Los perfiles de conducción son deterministas por vehículo: prudente, normal e imprudente. El límite legal (también por carril) es independiente de la capacidad física de la vía. El radar disuade de sobrepasarlo, los badenes y pasos elevados limitan físicamente a 20 km/h y la zona escolar fija el límite a 30 km/h.
- Inspector → **Seguridad vial**: límite, media observada, proporción de excesos (muestras de vehículos motorizados), accidentes acumulados, visibilidad y auditoría con medidas y costes. Los índices son estimaciones internas del juego, no predicciones reales. Estadísticas → Límites (cifras al acercarse), Exceso de velocidad, Riesgo vial y Accidentes.
- En cruces de tres o más vías se establece prioridad, ceda o STOP en cada acceso entrante. El STOP obliga a una detención; el ceda espera sólo si existe conflicto. El modo semáforo coordina todos los accesos elegibles. Los cruces de autovía siguen requiriendo rampas o separación de niveles.
- Los accidentes dependen de la exposición, velocidad, entorno urbano, visibilidad, estado de la vía, meteorología, distancia y frenadas. Coste directo: 140/450 monedas según gravedad, más servicios de emergencia y viajes perdidos por congestión. En modo libre sólo se registra el importe simulado. Los objetivos semanales premian reducir al menos un 20 % la tasa normalizada por exposición o mantenerla a cero, con una muestra suficiente: 400 monedas.
- Para construir, seleccionar un tramo o rotonda: el bocadillo sobre el mapa muestra el coste y permite confirmar o cancelar sin buscar el botón inferior. Los enlaces prefabricados también muestran confirmación anclada. Las partidas anteriores conservan la red y se migran las métricas.

## Desarrollo regional y obras

- Los barrios residenciales y polígonos industriales aparecen cuando una ciudad crece; cada uno genera desplazamientos de tipo distinto. El hospital aparece pronto y necesita un acceso conectado para recibir visitas. Las instalaciones y misiones se conservan al guardar.
- Abre **Estadísticas → Región → Misiones y financiación** para ver el progreso y las subvenciones de conexión, hospital, tiempos de viaje y congestión. Las recompensas se basan en viajes completados con muestras comparables y se conceden una sola vez. Las mejoras de seguridad mantienen su objetivo semanal.
- Las construcciones tienen plazos expresados en segundos de simulación. El cuadro de confirmación muestra el plazo y tramos cerrados; una obra nueva permanece cerrada, una ampliación compatible puede mantener un carril. El inspector enseña el plazo y si hay un desvío alternativo; los vehículos recalculan la ruta. Pausar detiene las obras. En modo libre se pueden terminar por adelantado.
- En **Infraestructura especial** del inspector: carriles de aceleración y desaceleración junto a rampas, carril de vehículos lentos en pendientes, cruces en T con STOP o ceda, glorietas turbo, vías de servicio y circunvalaciones. El catálogo incluye travesías, variantes, circunvalaciones y tres enlaces nuevos. Las autovías mantienen 2+2 carriles principales.
- En **Seguridad vial → Equipamiento de la vía**: panel de dirección por destino, límite variable por meteorología/densidad, pasarela peatonal a desnivel, mediana y guardarraíl. Los cambios tienen coste y efectos en la circulación o seguridad.

##  Estadísticas de ciudades y clases de carretera

- Pulsa el nombre de una ciudad sobre el mapa (Navegar, Inspector o Datos) para abrir su ficha. La lista de ciudades en estadísticas también permite consultarla con teclado. La población es la simulada; conductores, bicicletas y peatones activos son desplazamientos medidos, no un censo. Los contadores detallados indican desde cuándo se registran y las partidas anteriores preservan sus flujos históricos.
- En **Carreteras → Rurales** encontrarás la secundaria, tierra y cemento; en **Red**, la nacional y la vía rápida. Cada clase tiene precio, velocidad, capacidad cómoda por sentido, mantenimiento, desgaste, pendiente y sensibilidad al tiempo distintos. La vía rápida conserva dos carriles por sentido y necesita accesos locales, pero admite cruces a nivel.
- La ficha de seguridad muestra capacidad cómoda, tráfico medido y saturación de cada tramo. La intensidad aumenta el riesgo por vehículo de forma no lineal al superar la capacidad, especialmente en carreteras pequeñas. Los indicadores y capacidades son parámetros del juego, no recomendaciones de seguridad vial reales.

## Regiones grandes

- Los tres tamaños clásicos siguen disponibles y cargan las mismas semillas. Por defecto, la nueva región es de 288×288 con 26 ciudades; también hay 384×384 con 31 y 480×480 con 36. Las separaciones mínimas son 34, 48 y 60 hexágonos, respectivamente (antes 20). El presupuesto inicial se escala por tamaño, incluso en los escenarios.
- En regiones grandes, aleja el zoom para obtener una vista general de la red. Al acercarte se recuperan los sectores detallados; durante el desplazamiento solo se reutilizan texturas ya disponibles, y al detenerse se completan por etapas. No se cambia el arte de primer plano. El minimapa reutiliza el terreno y las búsquedas de rutas descartan componentes desconectados.
- `npm run bigmap-bench` mide generación, simulación y renderizado de una red de prueba grande; usa `CHROMIUM_PATH` si necesitas un ejecutable específico. `npm run bigmap-smoke` y `npm run giant-integration-smoke` verifican la región grande y los controles en el navegador (servidor Vite activo).

## Catálogo de carreteras simplificado

Carreteras: Tierra (25), Cemento (45), Urbana (90), Secundaria (105), Nacional (180), Vía rápida (300), Autovía (400) y Autopista (550). Son costes base por hexágono en terreno llano; la longitud, el relieve y los puentes alteran el presupuesto. La construcción en tierra firme de caminos de tierra es inmediata; las demás tienen duración según clase, longitud, número de carriles y terreno, con límite de 300 segundos simulados por proyecto. Los puentes, túneles, elevadas, rotondas, rampas y vías peatonales/ciclistas se encuentran en Estructuras. Los diseños de enlaces están en Predefinidas. Autopista y autovía son 2+2 con acceso únicamente a través de enlaces; la autopista mejora capacidad, firme y seguridad, y admite peajes configurables, nunca obligatorios. Se conservan los ID y atributos de las vías antiguas de las partidas guardadas. Parámetros en config.ts, road-classes.ts y construction.ts.

## Actualización automática de la PWA

La aplicación comprueba el service worker al abrirse, recuperar foco o conexión y cada minuto visible, sin usar la caché HTTP del script del worker. Cuando hay una versión activa nueva, se recarga desde el menú principal. Si hay una partida abierta, espera a **Guardar y salir**, que confirma primero la escritura en IndexedDB; no recarga una simulación activa ni borra partidas o ajustes. La última versión instalada sigue disponible sin conexión.

### Mando / Steam Deck

HexWay usa la Gamepad API nativa con mapping estándar. En Steam Deck abre
la web en un navegador compatible (HTTPS), en modo juego con una plantilla
Steam Input de mando. El trackpad puede emular ratón; el juego cambia entre
ratón, táctil y mando al detectar interacción. Si el primer botón descubre
el mando ante el navegador, suéltalo y púlsalo de nuevo.

- Stick izquierdo: cámara; derecho: cursor de precisión.
- A: seleccionar hexágono o control enfocado. Con carreteras, A marca el
  inicio y A marca el destino; revisa el coste y confirma con otra pulsación.
- B: cancelar trazado, cerrar diálogo o salir de selección de interfaz.
- X: carreteras; Y: inspección; LB/RB: herramienta anterior/siguiente.
- LT/RT: zoom alrededor del cursor. L3: centrar en primera ciudad; R3: cuadrícula.
- Cruceta: navegar controles y ajustar deslizadores horizontalmente.
- Select: velocidad; Start: ajustes (pausa mientras está abierto).
- Sensibilidad, zona muerta e inversión de cámara en Ajustes → Controles de mando.
- No se ejecutan acciones en segundo plano ni por botones mantenidos al reconectar.
  Los mandos con mapping no estándar deben configurarse como mando estándar
  en Steam Input; no se presupone que los botones traseros estén disponibles.

Pruebas: `npm test` y `npm run gamepad-smoke` (servidor Vite iniciado).
El segundo emula un mando estándar en Chromium a 1280 × 800; no equivale
a validación en una Steam Deck física.

### Calles de las ciudades

Los centros urbanos disponen de una red municipal inicial en partidas nuevas:
dos calles principales cortas orientadas hacia la ciudad vecina, con uno o dos
accesos de prioridad peatonal. En los cruces reales se instalan pasos de peatones.
Una capital regional de 10.000–12.999 habitantes conserva su mayor extensión y
sus edificios altos, pero solo recibe avenidas más largas, sin cuadrícula ni anillo
preconstruidos. Queda espacio para que el jugador amplíe la red. La red es
determinista, se adapta al terreno y no conecta ciudades entre sí. Las calles existentes se entregan sin
coste inicial ni valor de reventa; sus ampliaciones se pagan normalmente.

En el radio urbano (6 hexágonos en ciudades normales y 11 en la capital, excluidos agua y reservas), resaltado al
construir, solo se crean nuevas calles Urbanas, Peatonales o sendas de peatones.
Al trazar una carretera interurbana entre ciudades, sus tramos urbanos se
adaptan automáticamente a **Urbana**; el panel indica cuántos tramos cambian
de tipo y calcula el coste real. Las autovías/autopistas y las estructuras
especiales (salvo las rotondas en cruces compatibles) deben quedar fuera del perímetro y no pueden entrar mediante un
enlace predefinido o una modificación en bloque. Las circunvalaciones
automáticas ofrecen radios exteriores (7, 8 y 10; 12, 13 y 15 en la capital).

La calle **Peatonal** (ID 25, 70 monedas/hex, máximo 30 km/h) es una vía de
prioridad peatonal con un carril por sentido, acceso local de coches y
furgonetas, bicicletas y peatones; excluye camiones y autobuses. Se distingue por pavimento terracota con juntas;
la Urbana utiliza asfalto gris azulado y aceras claras. Ambos colores también
se representan en la vista general. Se conserva
la antigua senda únicamente peatonal (ID 8, 6 km/h) en Estructuras.
El presupuesto inicial y los guardados existentes no se alteran:
las carreteras antiguas se mantienen y las restricciones afectan a nuevas
obras y cambios de tipo. Tener calles locales no equivale a conectar una
ciudad con otra ni otorga objetivos o subvenciones.

### Analítica anónima

AlonApi recibe una apertura por documento, partidas nuevas (no reanudaciones), construcción confirmada de vías nuevas, conexiones interurbanas, avisos de accidentes, retos/escenarios completados y fin de partida por pérdida. No cuenta tráfico de la simulación por fotograma ni partidas de demostración. Las señales DNT/GPC se respetan y no se conservan identificadores, cookies, IP ni User-Agent completo para analítica; los datos son contadores agregados. El envío no bloquea la partida ni altera el guardado.

### Tráfico urbano y rotondas
Las redes de arranque siguen siendo pequeñas, pero generan desplazamientos locales reales (coches, furgonetas, bicicletas y peatones) desde el inicio, incluso si una ciudad todavía no tiene conexión interurbana. Cada viaje recorre calles entre dos nodos distintos de la misma ciudad; respeta sentidos, límites, cruces, obras y restricciones de acceso. La población y la capacidad limitan la densidad. Los desplazamientos aparecen en las estadísticas de su ciudad; no cuentan como viajes interurbanos, ni desbloquean subvenciones o ingresos regionales artificialmente.

Las rotondas se construyen eligiendo un cruce en Carreteras → Estructuras → Rotonda. Son compatibles con calles urbanas y peatonales que conservan sus tipos, velocidad y accesos. Se mantienen los requisitos de geometría, los costes, los plazos, los cedas de entrada y la prohibición de cruces a nivel en autovías.

### Cortes temporales y partidas guardadas
En el Inspector selecciona una salida de carretera y pulsa **Cortar carretera** o **Reabrir carretera**. Para varios tramos, selecciona ruta, pincel o carretera completa en **Editar tramos** y pulsa **Cortar/Reabrir selección**. Los cortes aparecen en rojo con una señal de entrada prohibida, bloquean ambos sentidos hasta reabrir, y no demuelen ni cambian el tipo ni el coste de la carretera. Las obras y accidentes siguen siendo independientes. Los vehículos ya dentro pueden salir si es posible; la simulación recalcula rutas o espera ante el corte.

**Continuar partida** muestra las partidas locales por última actividad, con capital/región, modo, tamaño, ciudades, semana y fecha/hora de última partida. Para guardados antiguos sin fecha registrada se muestra claramente la fecha de creación, si consta, no una fecha de juego inventada. Cada partida se puede borrar individualmente con confirmación; se mantiene el guardado automático local y no se modifica ni elimina ningún otro progreso.


### Conservación, crecimiento e industria

- **Firme y mantenimiento.** Los pasos reales de vehículos desgastan cada sentido según el pavimento; los camiones deterioran cuatro veces más que un coche, no se desgasta una carretera por estar sin tráfico. El estado del firme afecta a las velocidades reales, las estimaciones de ruta y el riesgo de accidente. En Inspector se ve la conservación, se puede reparar toda la carretera (120 monedas con el balance inicial) y en Editar tramos se programan reparaciones por lotes (60 monedas por tramo). Las obras respetan sus plazos, incidencias y presupuesto. Los parámetros están en `config.ts` y los factores de firme en `road-classes.ts`.
- **Crecimiento semanal.** Solo crecen ciudades con al menos cuatro viajes interurbanos motorizados completados, conexión legal de ida y vuelta, fiabilidad mínima del 60% y demora media de hasta 8 s. Crecimiento máximo del 5% semanal, limitado a 2,5 veces su población inicial; sin tráfico interurbano real, la población no aumenta. La población nueva aumenta la demanda regional y urbana dentro de los límites de simulación. El resumen de cada ciudad explica el último resultado.
- **Polígonos industriales.** Aparecen progresivamente fuera del radio de cualquier ciudad, también cuando no hay todavía carreteras conectadas. No ocupan vías existentes, agua o reservas; solo producen viajes de camión y regreso cuando existe acceso legal de ida y vuelta. Quedan vinculados a su ciudad, sin trasladar instalaciones antiguas en los guardados.
- **Circunvalaciones.** Misiones y financiación identifica ocho viajes comparables de paso por un tercer núcleo. Se concede un premio único por ciudad cuando al menos el 75% de ocho nuevos viajes equivalentes usa rutas fuera del núcleo, el tiempo medio no supera el 115% de la referencia y la ciudad conserva un acceso real. No cuenta construir una vía sin que los vehículos la utilicen, ni cerrar por completo la ciudad. En modo libre se mide la mejora, sin premio monetario.

### Rectas verticales

En la herramienta Carreteras, con el trazado **Directa**, marca dos hexágonos
cuyos centros estén alineados de norte a sur. La previsualización y el firme
seguirán una recta (también mediante arrastre con ratón, dos toques o mando).
La confirmación indica «Recta vertical». Los vehículos circulan sin penalización
de curvas artificiales; los carriles, costes por tramo, obras, señalización y
cierres continúan utilizando los tramos hexagonales habituales.

El trazado no atraviesa reservas ni bordes incompatibles entre agua, tierra y
zonas urbanas. Si no es posible construir la recta, se mantiene el planificador
normal. El modo «Menor coste» conserva su comportamiento. La geometría recta se
guarda en la partida, sin redibujar los caminos antiguos.

### Generación de ciudades y enlaces iniciales

Las ciudades nuevas nacen con una avenida horizontal y otra vertical recta
centradas en el núcleo urbano; se añade una calle peatonal corta (dos en la
capital). La capital tiene avenidas más largas, sin generar una malla densa.
Las reservas, los accidentes geográficos y los límites de la ciudad siguen
marcando dónde puede construirse. Cuando el relieve impide las dos avenidas
ortogonales, se utilizan los ejes convencionales viables.

El generador de enlaces de escenarios y de la demostración compara el trazado
habitual con alternativas de uno o dos tramos rectos (incluido el eje vertical).
Solo elige una alternativa con menos giros, con longitud como máximo un 12 %
mayor (o dos tramos adicionales) y coste estimado como máximo un 15 % mayor.
Las partidas existentes se cargan con su red guardada.

### Gestión de incidencias y prevención

Los accidentes aleatorios son mucho menos frecuentes y tienen una pérdida directa
más baja: las colas y la saturación son el reto principal. Pulsa «Gestionar»
en el aviso de accidente para actuar desde la ficha del tramo:

- Enviar una grúa externa por 55 monedas, o usar un equipo de asistencia
  contratado y libre sin pagar otro aviso. La policía y, en casos graves,
  la ambulancia acuden de forma automática donde haya acceso.
- Elegir un cierre completo o, cuando haya capacidad y sea seguro según la
  simulación, mantener carriles abiertos. Los cortes manuales y las obras
  siguen siendo independientes.
- Priorizar itinerarios alternativos; los coches se desvían si existe una ruta
  viable, sin bloquear ficticiamente el carril que permanece abierto.
- Obtener 70/130 monedas de bonificación por una incidencia gestionada si
  circulan al menos tres vehículos distintos durante ella. Solo se contabilizan
  pasos reales o vehículos que efectivamente avanzan por un desvío, no clics.

En Datos → Gestión de tráfico se pueden contratar hasta dos equipos por 90
monedas por semana (prorrateo en la semana de alta), ver los atascos que requieren
atención y abrir el mapa de riesgo preventivo. El riesgo es una estimación del
juego basada en las condiciones actuales, no un registro de accidentes pasados.
La configuración y las intervenciones activas se conservan al guardar.

La confirmación de construcción es ahora compacta, busca espacio libre fuera del
trazado y deja pasar la interacción con el mapa salvo en los botones de acción.
