const formular = document.querySelector('#bewerbung');
const geburtsdatum = document.querySelector('#geburtsdatum');
const lebenslauf = document.querySelector('#lebenslauf');

const heute = new Date();
const monat = String(heute.getMonth() + 1).padStart(2, '0');
const tag = String(heute.getDate()).padStart(2, '0');
geburtsdatum.max = `${heute.getFullYear()}-${monat}-${tag}`;

lebenslauf.addEventListener('change', () => {
  const datei = lebenslauf.files[0];
  const istPdf = !datei || (/\.pdf$/i.test(datei.name)
    && (!datei.type || datei.type === 'application/pdf'));
  lebenslauf.setCustomValidity(istPdf ? '' : 'Bitte wähle eine PDF-Datei aus.');
});

formular.addEventListener('invalid', () => {
  formular.classList.add('was-validated');
}, true);
