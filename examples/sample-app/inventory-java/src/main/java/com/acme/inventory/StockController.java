package com.acme.inventory;

import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/inventory")
public class StockController {

    @GetMapping("/stock/{sku}")
    public StockItem get(@PathVariable String sku) { return null; }

    @PostMapping("/stock/{sku}/reserve")
    public void reserve(@PathVariable String sku, @RequestParam int qty) { }
}
