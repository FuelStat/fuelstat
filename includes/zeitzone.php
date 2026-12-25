<?php
// Zeitzone der Web-App: Biazu rechnet Tage und Uhrzeiten in deutscher Zeit, wie die API (Europe/Berlin).
// Ohne diese Zeile gilt die Vorgabe aus der php.ini, auf Debian meist UTC. Dann zeigte der Admin-Bereich Uhrzeiten
// eine bzw. zwei Stunden zu früh, und eine Fahrt mit „12:00“ wurde als 13:00 Uhr gespeichert.
date_default_timezone_set('Europe/Berlin');
