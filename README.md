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
- **Importa foto** mostra la libreria in ordine cronologico decrescente. Dal selettore puoi aprire un album e selezionarlo interamente, anche se contiene più pagine di risultati. Le selezioni si sommano tra sorgenti.
- Ogni originale viene copiato integralmente. photobooks prepara immagini JPEG orientate per la stampa, anteprime e miniature. JPEG, PNG, WebP e HEIC/HEIF sono gestiti dai decoder inclusi nel container. Un formato illeggibile produce un errore esplicito. Riprendi un’importazione interrotta aprendo lo stesso libro nello stesso browser. Le foto già archiviate vengono riutilizzate tra progetti.
- In **Scrivania** trascina le stampe, scorri il piano e usa lo zoom. In **Galleria** trascina le miniature per ordinarle, oppure selezionane una e usa *Prima* e *Dopo*. Le etichette delle foto già utilizzate riportano le pagine.
- Trascina una foto sul libro o selezionala e scegli **Aggiungi alla pagina**. Sposta la cornice con un dito o il mouse, ridimensionala dall’angolo, regola il ritaglio sui due assi. Una cornice può attraversare la piega con larghezza libera. Una foto può essere inserita più volte. **Porta davanti** gestisce le sovrapposizioni.
- Da **Pagine** aggiungi pagine singole o doppie e riordina le singole facciate. Quando si separano pagine con un’immagine a cavallo della piega, ogni pagina conserva il proprio ritaglio. **Annulla** e **Ripristina** funzionano durante la sessione corrente.
- Apri **Copertina**, seleziona una foto e scegli **Usa in copertina**. Puoi regolare il ritaglio e modificare il titolo.
- **Anteprima** sfoglia il libro dalla copertina. **PDF** esporta la copertina e una facciata per foglio alle dimensioni fisiche del progetto. Stampa al 100%. Le pagine usano la derivata a risoluzione originale, la copertina viene composta a 300 dpi.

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
