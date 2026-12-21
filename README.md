# photobooks

Web app personale in italiano per progettare e stampare fotolibri usando la propria libreria Immich. Conserva originali, miniature, copertine e impaginazione sul server di photobooks. Dopo l’importazione l’editor funziona anche con Immich scollegato.

## Installazione con Docker Compose

Dalla cartella del progetto:

```sh
docker compose up -d --build
```

Apri [photobooks](http://localhost:3000). In **Impostazioni** inserisci l’URL di Immich raggiungibile **dal container** (ad esempio l’indirizzo LAN del server con porta 2283) e una chiave generata nel tuo profilo Immich con i permessi `asset.read`, `asset.view`, `asset.download` e `album.read`. photobooks verifica la chiave e la conserva nel database sul server. L’URL può comprendere un prefisso di reverse proxy e il suffisso `/api`.

Per accedere dal cellulare sulla stessa rete, crea un file `.env` accanto a `compose.yaml`:

```dotenv
PHOTOBOOKS_BIND=0.0.0.0
PHOTOBOOKS_PORT=3000
STUDIO_PASSWORD=scegli-una-password-personale
```

Esegui di nuovo `docker compose up -d` e apri sul telefono l’indirizzo LAN del server alla porta configurata. Il nome utente è **studio**. L’installazione predefinita ascolta soltanto su localhost. Per l’accesso remoto usa HTTPS tramite reverse proxy oppure una VPN privata. Se usi un proxy, conserva l’header Host originale.

## Aggiornare la prima versione

Se hai già installato Folio, esegui `docker compose stop folio` dalla vecchia installazione prima di sostituirne i file. Estrai i file aggiornati nella stessa cartella, conservando il file `.env` e lo stesso nome di progetto Compose. Poi esegui `docker compose up -d --build`. Il servizio `photobooks` riutilizza il volume `archivio` con i libri e le foto già salvati. Le precedenti variabili `FOLIO_BIND` e `FOLIO_PORT` sono ancora supportate.

## Lavorare su un libro

- Crea un progetto in A4 verticale, A4 orizzontale o quadrato 21 × 21 cm. Il titolo diventa il testo della copertina.
- **Importa** mostra la libreria in ordine cronologico decrescente. Dal selettore puoi aprire un album e selezionarlo interamente, anche se contiene più pagine di risultati. Le selezioni si sommano tra sorgenti.
- Ogni originale viene copiato integralmente. photobooks prepara immagini JPEG orientate per la stampa, anteprime e miniature. JPEG, PNG, WebP e HEIC/HEIF sono gestiti dai decoder inclusi nel container. Un formato illeggibile produce un errore esplicito. Riprendi un’importazione interrotta aprendo lo stesso libro nello stesso browser. Le foto già archiviate vengono riutilizzate tra progetti.
- In **Scrivania** compaiono solo le foto ancora da usare. Trascina le stampe sul piano e regola lo zoom con **+** e **−**. In **Galleria** una barra indica dove verrà inserita la miniatura che trascini. Le foto **Già usate** restano riutilizzabili nella seconda galleria, con l’indicazione delle pagine.
- Trascina una foto sul libro o selezionala e scegli **Aggiungi alla pagina**. Con l’impostazione **Originali**, al primo inserimento la cornice mantiene le proporzioni originali della foto. Sposta la cornice con un dito o il mouse, ridimensionala dall’angolo verde per cambiare il ritaglio. La barra verticale consente di ripristinare le proporzioni originali, adattare una dimensione alla pagina mantenendo le proporzioni attuali e bloccare le proporzioni con il lucchetto. Ridimensionando la cornice bloccata, larghezza e altezza variano insieme. Una cornice può attraversare la piega con larghezza libera. Una foto può essere inserita più volte. **Porta davanti** gestisce le sovrapposizioni.
- **Margini foto**, accanto a **Modifica formato**, apre la vista a pagina singola. Scegli le proporzioni dai pulsanti a destra e imposta i quattro margini trascinando i bordi tratteggiati o scrivendo i millimetri. Premi **Salva** per applicare il modello alle nuove foto. Le guide tratteggiate sono visibili durante la progettazione. Avvicina un bordo della foto per agganciarlo. **Adatta alla larghezza di una pagina** allinea la foto in alto sulla facciata da cui la selezioni e mantiene le proporzioni. Con margini impostati usa la larghezza fra le guide.
- Sotto il libro puoi aggiungere una pagina. Per rimuoverla, tocca uno spazio libero della facciata: il bordo verde indica la selezione. Premi **Rimuovi pagina** e conferma il numero nel popup. Apri **Ordina pagine** per spostare le facciate o aggiungere una doppia pagina. Quando si separano pagine con un’immagine a cavallo della piega, ogni pagina conserva il proprio ritaglio. **Annulla** e **Ripristina** funzionano durante la sessione corrente.
- La copertina (pagina 0) è affiancata dalla pagina 1 bianca, anche nel PDF. Le foto interne iniziano a pagina 2. Trascina una foto sulla metà sinistra e selezionala per spostarla, ridimensionarla, adattarla alla pagina o bloccarne le proporzioni. Tocca il titolo sulla copertina per scegliere allineamento, carattere e dimensione dalla barra verticale. **Modifica titolo** è disponibile da ogni pagina. **Modifica formato** è disponibile finché la selezione del libro è vuota.
- **Panoramica** mostra la copertina e le coppie di pagine affiancate con le foto impaginate. Tocca una miniatura per tornare alla pagina nel progetto. In progettazione e in **Anteprima** puoi sfogliare il libro con le frecce ← e →. **PDF** esporta la copertina e una facciata per foglio alle dimensioni fisiche del progetto. Stampa al 100%. Le pagine usano la derivata a risoluzione originale, la copertina viene composta a 300 dpi.

## Backup e ripristino

Il volume Compose `archivio`, montato su `/data`, include il database SQLite, la configurazione, gli originali e le immagini derivate. Contiene anche la chiave API. Proteggi le sue copie.

Con il servizio in esecuzione, dalla cartella del progetto:

```sh
docker compose stop photobooks
docker compose run --rm --no-deps -T photobooks tar -C /data -czf - . > photobooks-backup.tar.gz
docker compose start photobooks
```

Per ripristinare **in una nuova installazione con volume vuoto**, metti il backup accanto a Compose, quindi esegui:

```sh
docker compose build
docker compose run --rm --no-deps -T photobooks tar -C /data -xzf - < photobooks-backup.tar.gz
docker compose up -d
```

## Sviluppo e verifica

Python 3.12+, i pacchetti in `requirements.txt` e il font DejaVu Serif (su Debian: `fonts-dejavu-core`). Avvio locale: `uvicorn app:app --port 3000`. La directory dati predefinita è `./data`; si può cambiare con `DATA_DIR`. Il frontend è composto da moduli JavaScript nativi e CSS, senza servizi web esterni.

Il client usa il [contratto OpenAPI di Immich v3.3.4](https://github.com/immich-app/immich/blob/v3.3.4/open-api/immich-openapi-specs.json): ricerca con cursore, filtro `albumIds`, thumbnail e download originali. I test d’integrazione possono essere eseguiti con `python -m unittest discover -s tests`.
