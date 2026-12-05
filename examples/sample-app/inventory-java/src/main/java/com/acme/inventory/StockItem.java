package com.acme.inventory;

import jakarta.persistence.*;

@Entity
public class StockItem {
    @Id private String sku;
    private int onHand;
    private int reserved;
    private static final long serialVersionUID = 1L;
}
