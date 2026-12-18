const test = require('node:test');
const assert = require('node:assert');
const {
  aDiezmilesimas, centavosDeDiezmilesimas, aCentavos, importeEnCentavos, textoDeCentavos, numeroDeCentavos,
} = require('../src/utils/dinero');
const { calcularFacturacion } = require('../src/utils/facturacion');

// Referencia exacta con BigInt: tarifa en texto de 4 decimales → diezmilésimas → centavos mitad hacia arriba
const referencia = (paginas, tarifaTexto) => {
  const [entero, decimales = ''] = tarifaTexto.split('.');
  const diezmilesimas = BigInt(entero) * 10000n + BigInt((decimales + '0000').slice(0, 4));
  return Number((BigInt(paginas) * diezmilesimas + 50n) / 100n);
};

test('15 × 0,0150 = 0,23 (con Math.round sobre floats daba 0,22)', () => {
  assert.strictEqual(importeEnCentavos(15, '0.0150'), 23);
  assert.strictEqual(importeEnCentavos(15, 0.015), 23);
});

test('los casos x,xx5 suben, como ROUND de Excel', () => {
  assert.strictEqual(importeEnCentavos(1, '0.0050'), 1);
  assert.strictEqual(importeEnCentavos(1, '0.0049'), 0);
  assert.strictEqual(importeEnCentavos(3, '0.0350'), 11); // 0,105
  assert.strictEqual(importeEnCentavos(7, '0.1350'), 95); // 0,945
});

test('coincide con la referencia exacta en todas las combinaciones de tarifas típicas', () => {
  const tarifas = ['0.0150', '0.0250', '0.0350', '0.0450', '0.1150', '0.1350', '0.0125', '0.0875', '0.2500', '1.0050'];
  let fallos = 0;
  for (const tarifa of tarifas) {
    for (let paginas = 0; paginas <= 20000; paginas++) {
      if (importeEnCentavos(paginas, tarifa) !== referencia(paginas, tarifa)) fallos++;
    }
  }
  assert.strictEqual(fallos, 0);
});

test('aDiezmilesimas corrige el ruido de la multiplicación y acepta texto, número o vacío', () => {
  assert.strictEqual(aDiezmilesimas('0.0150'), 150);
  assert.strictEqual(aDiezmilesimas(0.015), 150);
  assert.strictEqual(aDiezmilesimas(null), 0);
  assert.strictEqual(aDiezmilesimas(''), 0);
  assert.strictEqual(aDiezmilesimas('abc'), 0);
});

test('centavos a texto sin pasar por punto flotante', () => {
  assert.strictEqual(textoDeCentavos(0), '0.00');
  assert.strictEqual(textoDeCentavos(5), '0.05');
  assert.strictEqual(textoDeCentavos(39548), '395.48');
  assert.strictEqual(textoDeCentavos(-105), '-1.05');
  assert.strictEqual(numeroDeCentavos(47589), 475.89);
  assert.strictEqual(aCentavos('395.48'), 39548);
  assert.strictEqual(aCentavos('0.005'), 1);
  assert.strictEqual(centavosDeDiezmilesimas(-50), -1);
});

test('la factura de un contrato ya no pierde el centavo', () => {
  const f = calcularFacturacion(
    {
      impresiones_bn_incluidas: 15, costo_impresion_bn: '0.0150', costo_x_excedente_impresion_bn: '0.0150',
      impresiones_color_incluidas: 0, costo_impresion_color: '0', costo_x_excedente_impresion_color: '0.0350',
      facturacion_de_impresora: 'DIFERENCIAR',
    },
    { bn: 30, color: 3 },
    '10.005'
  );
  assert.strictEqual(f.bn.cuota_fija, '0.23');
  assert.strictEqual(f.bn.monto_excedente, '0.23');
  assert.strictEqual(f.color.monto_excedente, '0.11');
  assert.strictEqual(f.renta, '10.01');
  assert.strictEqual(f.total, '10.58'); // 0,23 + 0,23 + 0,11 + 10,01: suma de lo que se muestra
});
