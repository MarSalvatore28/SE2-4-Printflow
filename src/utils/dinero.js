/**
 * Dinero sin errores de punto flotante.
 *
 * Por qué existe: `Math.round(15 * 0.015 * 100) / 100` da 0.22 y no 0.23, porque 15 × 0.015 en
 * punto flotante es 0.22499999999999998. Con las tarifas típicas, ~4 % de las líneas salían con un
 * centavo de menos, y la factura de PrintFlow no cuadraba con la del ERP de DOX (que redondea como
 * ROUND de Excel: mitad hacia arriba).
 *
 * La regla: las tarifas tienen 4 decimales en la base (numeric(10,4), migración 035), así que se
 * pasan a DIEZMILÉSIMAS enteras; consumo × tarifa es entonces un entero exacto, y se redondea a
 * CENTAVOS una sola vez, mitad hacia arriba. Los montos de 2 decimales (renta, totales) se pasan a
 * centavos enteros y se suman como enteros.
 */

// Un valor con hasta 4 decimales (número o texto de PostgreSQL) a diezmilésimas enteras.
// Math.round corrige el ruido de la multiplicación (0.015 * 10000 = 149.99999999999997 → 150).
const aDiezmilesimas = (valor) => Math.round((Number(valor) || 0) * 10000);

// Diezmilésimas enteras a centavos, mitad hacia arriba (los importes nunca son negativos; si lo
// fueran, se redondea el valor absoluto para que -0,005 dé -0,01, como ROUND de Excel).
const centavosDeDiezmilesimas = (diezmilesimas) => {
  const signo = diezmilesimas < 0 ? -1 : 1;
  return signo * Math.floor((Math.abs(diezmilesimas) + 50) / 100);
};

// Un monto (número o texto, hasta 4 decimales) a centavos enteros, mitad hacia arriba.
const aCentavos = (valor) => centavosDeDiezmilesimas(aDiezmilesimas(valor));

// Páginas × tarifa por página, en centavos enteros, mitad hacia arriba.
const importeEnCentavos = (paginas, tarifa) =>
  centavosDeDiezmilesimas((Number(paginas) || 0) * aDiezmilesimas(tarifa));

// Centavos enteros a texto con 2 decimales («395.48»), sin pasar por punto flotante.
const textoDeCentavos = (centavos) => {
  const signo = centavos < 0 ? '-' : '';
  const absoluto = Math.abs(centavos);
  return `${signo}${Math.floor(absoluto / 100)}.${String(absoluto % 100).padStart(2, '0')}`;
};

// Centavos enteros a número con 2 decimales (para las respuestas que ya eran números).
const numeroDeCentavos = (centavos) => Number(textoDeCentavos(centavos));

module.exports = {
  centavosDeDiezmilesimas,
  aDiezmilesimas,
  aCentavos,
  importeEnCentavos,
  textoDeCentavos,
  numeroDeCentavos,
};
