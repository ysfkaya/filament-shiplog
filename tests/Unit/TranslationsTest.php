<?php

use Illuminate\Support\Arr;

it('ships every translation key in every locale', function (string $locale): void {
    $keys = fn (string $locale): array => array_keys(Arr::dot(
        require __DIR__ . "/../../resources/lang/{$locale}/shiplog.php",
    ));

    expect($keys($locale))->toEqualCanonicalizing($keys('en'));
})->with(
    fn (): array => array_map(basename(...), glob(__DIR__ . '/../../resources/lang/*', GLOB_ONLYDIR) ?: []),
);
